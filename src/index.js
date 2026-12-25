import fs from 'node:fs'
import path from 'node:path'

export const name = 'demandMcp'
export const inject = ['tools', 'pluginManager', 'webServer']

/**
 * Desktop automation channels that must stay available: `wincu` drives other
 * windows, `ui-hands` drives the DSH host window itself. Refuse to switch them
 * off unless the caller passes `force: true`.
 */
const PROTECTED = new Set(['wincu', 'ui-hands'])

function norm(s) {
  return String(s ?? '').trim().toLowerCase()
}

/** Parse `- id: X` + `serverName: Y` pairs out of the profile patch. */
function readServerNames(profileDir) {
  const map = new Map()
  if (!profileDir) return map
  try {
    const text = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8')
    const lines = text.split(/\r?\n/)
    let id = null
    for (const line of lines) {
      const m = /^\s*-\s+id:\s*(\S+)\s*$/.exec(line)
      if (m) { id = m[1]; continue }
      if (id !== null) {
        const sn = /^\s+serverName:\s*(\S+)\s*$/.exec(line)
        if (sn) { map.set(id, sn[1]); id = null }
        else if (/^\S/.test(line) && line.trim() !== '') id = null
      }
    }
  } catch { /* profile patch unreadable: fall back to patchId-derived names */ }
  return map
}

function profileDirOf(pm) {
  try {
    const p = pm?.profile?.dir ?? pm?.profile?.profileDir
    return typeof p === 'string' && p !== '' ? p : null
  } catch { return null }
}

async function discover(pm) {
  const rows = await pm.listPlugins()
  const names = readServerNames(profileDirOf(pm))
  return rows
    .filter(r => r && r.moduleName === '@deepseek-ai/dsh-mcp-client')
    .map(r => {
      const patchId = r.patchId ?? r.entryId
      const serverName = names.get(patchId)
        ?? (typeof patchId === 'string' && patchId.startsWith('mcp-') ? patchId.slice(4) : undefined)
        ?? patchId
      return {
        entryId: r.entryId,
        patchId,
        serverName,
        enabled: r.enabled ?? null,
        fiberPhase: r.fiberPhase ?? null,
        readOnly: r.readOnlyReason !== undefined,
        protected: PROTECTED.has(norm(serverName)),
      }
    })
}

function findServer(servers, query) {
  const k = norm(query)
  if (k === '') return undefined
  return servers.find(s =>
    norm(s.serverName) === k ||
    norm(s.patchId) === k ||
    norm(s.entryId) === k,
  )
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(payload))
}

export function apply(ctx) {
  const pm = ctx.pluginManager

  async function listServers() {
    try {
      return { ok: true, servers: await discover(pm) }
    } catch (error) {
      return { ok: false, error: `listPlugins failed: ${error?.message ?? String(error)}` }
    }
  }

  async function setServer({ server, enabled, force }) {
    const list = await listServers()
    if (!list.ok) return list
    const s = findServer(list.servers, server)
    if (!s) {
      return {
        ok: false,
        error: `unknown MCP server: ${String(server)}`,
        available: list.servers.map(x => x.serverName),
      }
    }

    const enable = enabled === true
    if (!enable && PROTECTED.has(norm(s.serverName)) && force !== true) {
      return {
        ok: false,
        error: `refused: ${s.serverName} is a protected desktop automation channel; pass force=true to override`,
        protected: true,
      }
    }

    try {
      const result = await pm.setPluginEnabled(s.entryId, enable)
      return {
        ok: true,
        server: s.serverName,
        entryId: s.entryId,
        enabled: enable,
        changed: result?.changed ?? null,
        application: result?.application ?? null,
        warnings: result?.warnings ?? [],
        note: enable
          ? 'Tools restored; no restart needed.'
          : 'Tool schemas removed from the next request; no restart needed.',
      }
    } catch (error) {
      return { ok: false, error: `setPluginEnabled failed: ${error?.message ?? String(error)}` }
    }
  }

  const tool = {
    name: 'demand_mcp',
    description: [
      'Toggle MCP server instances on demand without uninstalling or restarting DSH.',
      'action=list lists every @deepseek-ai/dsh-mcp-client instance with its current enabled state.',
      'action=off <server> disables that server so its tool schemas leave the next model request; action=on <server> restores it.',
      'server accepts serverName (rea, wincu, snowluma, ...), patch id (mcp-rea), or entryId (include:mcp-rea).',
      'wincu and ui-hands are protected desktop automation channels: off is refused unless force=true.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['list', 'off', 'on'] },
        server: { type: 'string', description: 'MCP serverName, patch id, or entryId' },
        force: { type: 'boolean', description: 'Allow switching off a protected channel (wincu / ui-hands). Default false.' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render(_args, value) { return [{ type: 'text', text: JSON.stringify(value, null, 2) }] },
    },
    async execute(args) {
      const action = args?.action
      if (!['list', 'off', 'on'].includes(action)) {
        return { ok: false, error: `unknown action: ${String(action)}`, allowed: ['list', 'off', 'on'] }
      }
      if (action === 'list') return listServers()
      return setServer({ server: args?.server, enabled: action === 'on', force: args?.force })
    },
  }

  const dispose = ctx.tools.register(tool)
  ctx.effect(() => () => dispose(), 'demand-mcp.tool')

  ctx.effect(() => {
    const handler = async (req, res) => {
      try {
        const pathname = String(req.url ?? '').split('?')[0].replace(/\/+$/, '')
        if (req.method === 'GET' && pathname.endsWith('/api/list')) {
          sendJson(res, 200, await listServers())
          return
        }
        if (req.method === 'POST' && pathname.endsWith('/api/set')) {
          let body = {}
          try {
            const chunks = []
            for await (const c of req) chunks.push(c)
            const raw = Buffer.concat(chunks).toString('utf8')
            if (raw) body = JSON.parse(raw)
          } catch { body = {} }
          sendJson(res, 200, await setServer({
            server: body?.server,
            enabled: body?.enabled === true,
            force: body?.force === true,
          }))
          return
        }
        sendJson(res, 404, { ok: false, error: 'unknown demand-mcp endpoint' })
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String(error?.message ?? error) })
      }
    }
    return ctx.webServer.register({ kind: 'prefix', path: '/demand-mcp', handler })
  }, 'demand-mcp: api routes')
}
