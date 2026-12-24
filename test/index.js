import test from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '../src/index.js'

function fakeCtx(rows, opts = {}) {
  const calls = []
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
    effect(fn) { fn() },
  }
  apply(ctx)
  return { tool, calls, pm }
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
