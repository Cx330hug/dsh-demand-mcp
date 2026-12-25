import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/index.js'

function fakeCtx(rows, opts = {}) {
  const calls = []
  const routes = []
  let tool = null
  const pm = {
    profile: opts.profile ?? { dir: null },
    async listPlugins() { return rows },
    async setPluginEnabled(entryId, enabled) {
      calls.push({ entryId, enabled })
      if (opts.fail) throw new Error('boom')
      return { changed: true, application: 'applied', warnings: [] }
    },
  }
  const ctx = {
    pluginManager: pm,
    tools: { register(t) { tool = t; return () => {} } },
    webServer: { register(r) { routes.push(r); return () => {} } },
    effect(fn) { fn() },
  }
  apply(ctx)
  return { tool, calls, pm, routes }
}

async function api(routes, method, path, body) {
  const route = routes.find(r => r.path === '/demand-mcp')
  assert.ok(route, 'prefix route registered')
  let status = 0
  let out = ''
  const res = {
    writeHead(code) { status = code },
    end(chunk) { out = chunk ? String(chunk) : '' },
  }
  const req = { method, url: path, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) } }
  await route.handler(req, res)
  let json = null
  try { json = JSON.parse(out) } catch {}
  return { status, json }
}

const ROWS = [
  { entryId: 'include:mcp-rea', moduleName: '@deepseek-ai/dsh-mcp-client', patchId: 'mcp-rea', enabled: false, fiberPhase: 'active' },
  { entryId: 'include:mcp-wincu', moduleName: '@deepseek-ai/dsh-mcp-client', patchId: 'mcp-wincu', enabled: true, fiberPhase: 'active' },
  { entryId: 'include:mcp-ui-hands', moduleName: '@deepseek-ai/dsh-mcp-client', patchId: 'mcp-ui-hands', enabled: true, fiberPhase: 'active' },
  { entryId: 'include:tool-fs', moduleName: '@deepseek-ai/dsh-tool-fs', patchId: 'tool-fs', enabled: true },
]

test('list returns only mcp-client instances', async () => {
  const { tool } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'list' })
  assert.equal(r.ok, true)
  assert.deepEqual(r.servers.map(s => s.serverName), ['rea', 'wincu', 'ui-hands'])
  assert.equal(r.servers[0].enabled, false)
})

test('off rea disables the server by entryId', async () => {
  const { tool, calls } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'off', server: 'rea' })
  assert.equal(r.ok, true)
  assert.equal(r.enabled, false)
  assert.deepEqual(calls, [{ entryId: 'include:mcp-rea', enabled: false }])
})

test('on rea enables the server', async () => {
  const { tool, calls } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'on', server: 'mcp-rea' })
  assert.equal(r.ok, true)
  assert.deepEqual(calls, [{ entryId: 'include:mcp-rea', enabled: true }])
})

test('unknown server reports available names', async () => {
  const { tool, calls } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'off', server: 'nope' })
  assert.equal(r.ok, false)
  assert.deepEqual(r.available, ['rea', 'wincu', 'ui-hands'])
  assert.equal(calls.length, 0)
})

test('protected channel refuses off without force', async () => {
  const { tool, calls } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'off', server: 'wincu' })
  assert.equal(r.ok, false)
  assert.equal(r.protected, true)
  assert.equal(calls.length, 0)
})

test('protected channel allows off with force', async () => {
  const { tool, calls } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'off', server: 'wincu', force: true })
  assert.equal(r.ok, true)
  assert.deepEqual(calls, [{ entryId: 'include:mcp-wincu', enabled: false }])
})

test('unknown action rejected', async () => {
  const { tool } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'toggle', server: 'rea' })
  assert.equal(r.ok, false)
  assert.match(r.error, /unknown action/)
})

test('setPluginEnabled failure is returned as structured error', async () => {
  const { tool } = fakeCtx(ROWS, { fail: true })
  const r = await tool.execute({ action: 'off', server: 'rea' })
  assert.equal(r.ok, false)
  assert.match(r.error, /boom/)
})

test('list marks protected desktop automation channels', async () => {
  const { tool } = fakeCtx(ROWS)
  const r = await tool.execute({ action: 'list' })
  const byName = Object.fromEntries(r.servers.map(s => [s.serverName, s]))
  assert.equal(byName.wincu.protected, true)
  assert.equal(byName['ui-hands'].protected, true)
  assert.equal(byName.rea.protected, false)
})

test('HTTP GET /demand-mcp/api/list lists servers', async () => {
  const { routes } = fakeCtx(ROWS)
  const r = await api(routes, 'GET', '/demand-mcp/api/list')
  assert.equal(r.status, 200)
  assert.equal(r.json.ok, true)
  assert.deepEqual(r.json.servers.map(s => s.serverName), ['rea', 'wincu', 'ui-hands'])
})

test('HTTP POST /demand-mcp/api/set toggles a server', async () => {
  const { routes, calls } = fakeCtx(ROWS)
  const r = await api(routes, 'POST', '/demand-mcp/api/set', { server: 'rea', enabled: true })
  assert.equal(r.status, 200)
  assert.equal(r.json.ok, true)
  assert.equal(r.json.enabled, true)
  assert.deepEqual(calls, [{ entryId: 'include:mcp-rea', enabled: true }])
})

test('HTTP POST /demand-mcp/api/set enforces protected channels', async () => {
  const { routes, calls } = fakeCtx(ROWS)
  const denied = await api(routes, 'POST', '/demand-mcp/api/set', { server: 'wincu', enabled: false })
  assert.equal(denied.json.ok, false)
  assert.equal(denied.json.protected, true)
  assert.equal(calls.length, 0)
  const allowed = await api(routes, 'POST', '/demand-mcp/api/set', { server: 'wincu', enabled: false, force: true })
  assert.equal(allowed.json.ok, true)
  assert.deepEqual(calls, [{ entryId: 'include:mcp-wincu', enabled: false }])
})

test('HTTP unknown endpoint returns 404', async () => {
  const { routes } = fakeCtx(ROWS)
  const r = await api(routes, 'GET', '/demand-mcp/api/nope')
  assert.equal(r.status, 404)
  assert.equal(r.json.ok, false)
})
