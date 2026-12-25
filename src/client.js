/**
 * dsh-demand-mcp — browser half (DSH Web GUI)
 *
 * Registers a sidebar panel entry ("MCP 开关") and its main panel. The panel
 * lists every @deepseek-ai/dsh-mcp-client instance and toggles one on/off via
 * the host half's JSON API (/demand-mcp/api/list, /demand-mcp/api/set).
 * Built in the DSH client-module handshake format: window.__ModuleLoader__.load({ id, factory }).
 */
window.__ModuleLoader__.load({
  id: 'dsh-demand-mcp',
  factory: function (require) {
    var module = { exports: {} }
    var exports = module.exports
    var React = require('react')
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useCallback = React.useCallback
    var API = '/demand-mcp/api'

    var CSS = [
      '.dm-root{height:100%;overflow:auto;padding:22px 26px 40px;font-size:13px;line-height:1.6;color:var(--dsw-alias-label-primary,#1f2937);background:var(--dsw-alias-bg-base,transparent)}',
      '.dm-inner{max-width:880px;margin:0 auto;display:flex;flex-direction:column;gap:14px}',
      '.dm-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
      '.dm-title{font-size:17px;font-weight:650;letter-spacing:.2px}',
      '.dm-sub{color:var(--dsw-alias-label-secondary,#6b7280);font-size:12px}',
      '.dm-spacer{flex:1}',
      '.dm-btn{border:1px solid var(--dsw-alias-border-l2,#d1d5db);background:transparent;color:inherit;border-radius:8px;padding:5px 12px;font-size:12px;cursor:pointer}',
      '.dm-btn:hover{border-color:var(--dsw-alias-brand-primary,#2563eb)}',
      '.dm-btn:disabled{opacity:.45;cursor:not-allowed}',
      '.dm-btn.off{border-color:var(--dsw-alias-state-error-primary,#b91c1c);color:var(--dsw-alias-state-error-primary,#b91c1c)}',
      '.dm-btn.off:hover{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#b91c1c) 10%,transparent)}',
      '.dm-btn.on{border-color:var(--dsw-alias-state-success-primary,#16a34a);color:var(--dsw-alias-state-success-primary,#15803d)}',
      '.dm-btn.on:hover{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 10%,transparent)}',
      '.dm-card{background:var(--dsw-alias-bg-layer-2,color-mix(in srgb,var(--dsw-alias-bg-base,#f7f7f8) 82%,transparent));border:1px solid var(--dsw-alias-border-l1,#e5e7eb);border-radius:10px;padding:12px 14px}',
      '.dm-row{display:flex;align-items:center;gap:12px;padding:10px 2px;border-top:1px solid var(--dsw-alias-border-l1,#eceef1)}',
      '.dm-row:first-child{border-top:none}',
      '.dm-name{font-weight:600;font-size:13px;display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
      '.dm-id{color:var(--dsw-alias-label-secondary,#6b7280);font-size:11px;margin-top:1px}',
      '.dm-badge{display:inline-block;padding:1px 8px;border-radius:999px;font-size:10.5px;font-weight:600;border:1px solid var(--dsw-alias-border-l1,#ddd)}',
      '.dm-badge.ok{color:var(--dsw-alias-state-success-primary,#15803d);border-color:var(--dsw-alias-state-success-primary,#16a34a)}',
      '.dm-badge.no{color:var(--dsw-alias-label-secondary,#6b7280)}',
      '.dm-badge.lock{color:var(--dsw-alias-state-warn-primary,#b45309);border-color:var(--dsw-alias-state-warn-primary,#b45309)}',
      '.dm-warn{color:var(--dsw-alias-state-warn-primary,#b45309);font-size:12px}',
      '.dm-dim{color:var(--dsw-alias-label-secondary,#6b7280)}',
      '.dm-err{color:var(--dsw-alias-state-error-primary,#b91c1c)}',
      '.dm-actions{display:flex;gap:8px;align-items:center;flex:none}',
      '.dm-empty{color:var(--dsw-alias-label-secondary,#6b7280);padding:18px 4px}',
      '.dm-msg{border-left:3px solid var(--dsw-alias-brand-primary,#2563eb);border-radius:6px;padding:8px 12px;font-size:12px}',
    ].join('\n')

    var styled = false
    function ensureStyles() {
      if (styled || typeof document === 'undefined') return
      var el = document.createElement('style')
      el.setAttribute('data-demand-mcp', '')
      el.textContent = CSS
      document.head.appendChild(el)
      styled = true
    }

    async function apiList() {
      var res = await fetch(API + '/list', { headers: { accept: 'application/json' } })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    }

    async function apiSet(server, enabled, force) {
      var res = await fetch(API + '/set', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ server: server, enabled: enabled, force: force === true }),
      })
      if (!res.ok) throw new Error('HTTP ' + res.status)
      return res.json()
    }

    function Panel() {
      var stateSt = useState({ loading: true, error: '', servers: [] })
      var state = stateSt[0], setState = stateSt[1]
      var busySt = useState('')
      var busy = busySt[0], setBusy = busySt[1]
      var confirmSt = useState('')
      var confirm = confirmSt[0], setConfirm = confirmSt[1]
      var msgSt = useState('')
      var msg = msgSt[0], setMsg = msgSt[1]

      var load = useCallback(function () {
        setState(function (s) { return { loading: s.servers.length === 0, error: '', servers: s.servers } })
        apiList().then(function (j) {
          if (j && j.ok) {
            setState({ loading: false, error: '', servers: j.servers || [] })
          } else {
            setState(function (s) { return { loading: false, error: (j && j.error) || '加载失败', servers: s.servers } })
          }
        }).catch(function (e) {
          setState(function (s) { return { loading: false, error: String((e && e.message) || e), servers: s.servers } })
        })
      }, [])

      useEffect(function () { load() }, [load])

      function toggle(s, enabled, force) {
        setBusy(s.serverName)
        setMsg('')
        apiSet(s.serverName, enabled, force === true).then(function (j) {
          if (j && j.ok) {
            setMsg((enabled ? '已开启 ' : '已关闭 ') + s.serverName +
              (enabled ? '：工具已恢复。' : '：下一轮模型请求不再携带它的工具定义。'))
          } else {
            setMsg('操作失败：' + ((j && j.error) || '未知错误'))
          }
        }).catch(function (e) {
          setMsg('操作失败：' + String((e && e.message) || e))
        }).then(function () {
          setBusy('')
          setConfirm('')
          load()
        })
      }

      var servers = state.servers || []
      var onCount = 0
      for (var i = 0; i < servers.length; i++) if (servers[i].enabled) onCount++

      return h('div', { className: 'dm-root' },
        h('div', { className: 'dm-inner' },
          h('div', { className: 'dm-head' },
            h('div', null,
              h('div', { className: 'dm-title' }, 'MCP 开关'),
              h('div', { className: 'dm-sub' }, '按需启用 / 关闭 MCP 服务器：关闭后它的工具定义不再出现在下一轮模型请求里，随时可以再开回来。')),
            h('div', { className: 'dm-spacer' }),
            h('button', {
              className: 'dm-btn',
              disabled: busy !== '',
              onClick: load,
            }, state.loading ? '加载中…' : '刷新')),

          h('div', { className: 'dm-card' },
            h('div', { className: 'dm-head', style: { marginBottom: 4 } },
              h('span', { className: 'dm-sub' },
                '共 ' + servers.length + ' 个 MCP · 已启用 ' + onCount + ' 个 · 已关闭 ' + (servers.length - onCount) + ' 个'),
              h('div', { className: 'dm-spacer' }),
              h('span', { className: 'dm-dim', style: { fontSize: 11 } }, '来源：@deepseek-ai/dsh-mcp-client')),
            state.error ? h('div', { className: 'dm-err', style: { padding: '8px 0' } }, '加载失败：' + state.error) : null,
            state.loading ? h('div', { className: 'dm-empty' }, '加载中…') : null,
            !state.loading && servers.length === 0 && !state.error ? h('div', { className: 'dm-empty' }, '没有发现 MCP 服务器实例。') : null,
            servers.map(function (s) {
              var isProtected = s.protected === true || s.serverName === 'wincu' || s.serverName === 'ui-hands'
              var isBusy = busy === s.serverName
              var confirming = confirm === s.serverName
              var isReadOnly = s.readOnly === true
              return h('div', { key: s.entryId || s.serverName, className: 'dm-row' },
                h('div', { style: { minWidth: 0, flex: 1 } },
                  h('div', { className: 'dm-name' },
                    s.serverName,
                    h('span', { className: 'dm-badge ' + (s.enabled ? 'ok' : 'no') }, s.enabled ? '已启用' : '已关闭'),
                    isProtected ? h('span', { className: 'dm-badge lock' }, '受保护') : null,
                    isReadOnly ? h('span', { className: 'dm-badge no' }, '只读') : null),
                  h('div', { className: 'dm-id' }, s.entryId || s.patchId || ''),
                  confirming ? h('div', { className: 'dm-warn', style: { marginTop: 4 } },
                    '这是桌面自动化主通道（wincu 操控其他窗口 / ui-hands 操控 DSH 宿主窗口），关闭后这些操作将不可用。',
                    h('div', { style: { display: 'flex', gap: 8, marginTop: 6 } },
                      h('button', {
                        className: 'dm-btn off',
                        disabled: isBusy,
                        onClick: function () { toggle(s, false, true) },
                      }, isBusy ? '处理中…' : '确认关闭'),
                      h('button', {
                        className: 'dm-btn',
                        disabled: isBusy,
                        onClick: function () { setConfirm('') },
                      }, '取消'))) : null),
                h('div', { className: 'dm-actions' },
                  h('button', {
                    className: 'dm-btn ' + (s.enabled ? 'off' : 'on'),
                    disabled: isBusy || isReadOnly,
                    onClick: function () {
                      if (isReadOnly) return
                      if (s.enabled && isProtected) { setConfirm(s.serverName); return }
                      toggle(s, !s.enabled, false)
                    },
                  }, isBusy ? '处理中…' : (s.enabled ? '关闭' : '开启'))))
            })),

          msg ? h('div', { className: 'dm-card dm-msg' }, msg) : null,
          h('div', { className: 'dm-sub' },
            '说明：关闭只是把该 MCP 的工具 schema 从下一轮模型请求里移除，不是访问控制；重新开启后工具立即恢复，无需重启 DSH。'))
      )
    }

    function PanelIcon(props) {
      return h('span', {
        title: 'MCP 开关',
        style: { fontSize: (props && props.size) || 16, lineHeight: 1 },
      }, '⏻')
    }

    var inject = ['slots']
    function apply(ctx) {
      ensureStyles()
      ctx.slots.inject('sidebar.panellist', function () {
        return ctx.slots.register(
          { name: 'sidebar.panellist', id: 'demand-mcp', order: 92, label: 'MCP 开关' },
          PanelIcon
        )
      })
      ctx.slots.inject('main', function () {
        return ctx.slots.register(
          { name: 'main', key: 'demand-mcp' },
          function () { return h(Panel) }
        )
      })
    }

    exports.inject = inject
    exports.apply = apply
    return module.exports
  }
})
