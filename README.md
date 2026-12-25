# dsh-demand-mcp

把 MCP server 的工具 schema 切成**按需暴露**：不卸载插件、不重启 DSH，需要时一键恢复。

> Toggle MCP server tool schemas on demand for DeepSeek Harness — no uninstall, no restart.

## 为什么需要

DSH 会把所有已启用 MCP server 的工具 schema 全部注入每一次模型请求。本机实测（DSH 0.2.2-rc.1，desktop profile）：

| 指标 | 数值 |
|---|---:|
| tools 总数 | 567 |
| tools JSON 字符 | 523,907 |
| 其中 `mcp__rea__*` | 229 个工具 / 281,443 字符（占全部 tools 53.7%） |
| 停用 REA 后 tools | 338 个 / 242,006 字符（**−53.8%**） |

重工具（逆向、清理、桌面操控等）平时用不上，却每轮都在付 token。这个插件让它们只在需要时出现。

## 安装

从 GitHub 安装：

```bash
dsh plugin --profile desktop add https://github.com/Cx330hug/dsh-demand-mcp
```

或在 DSH 桌面端「插件 → 安装」里填上面的地址。

手动安装：把本目录复制到 `<DSH_HOME>/profiles/desktop/node_modules/dsh-demand-mcp`，在 profile 的 `package.json` 的 `dependencies` 加 `"dsh-demand-mcp": "1.0.0"`、`dsh.profile.bundles` 加 `"dsh-demand-mcp"`，然后重载插件。

## 使用

### Web GUI 面板（推荐）

安装后在 DSH 侧栏出现「**MCP 开关**」入口（⏻），点开即可看到所有 MCP server 的启用/关闭状态，一键切换，受保护通道关闭前会二次确认。面板通过宿主半侧的 JSON API 工作：

| 路由 | 作用 |
|---|---|
| `GET /demand-mcp/api/list` | 返回 `{ ok, servers }`，含 `serverName`、`entryId`、`enabled`、`protected` 等 |
| `POST /demand-mcp/api/set` | body `{ server, enabled, force? }`，切换指定 server |

### 模型工具

`demand_mcp({ action, server, force? })`：

| action | 作用 |
|---|---|
| `list` | 列出所有 `@deepseek-ai/dsh-mcp-client` 实例及当前启用状态 |
| `off <server>` | 禁用该 server 实例，工具 schema 从下一次请求消失 |
| `on <server>` | 恢复该 server 实例，工具 schema 回来 |

`server` 支持三种写法：

- `serverName`：`rea`、`wincu`、`snowluma`、`cleanc`、`nvidia-app`…
- patch id：`mcp-rea`
- entryId：`include:mcp-rea`

示例：

```json
{ "action": "list" }
{ "action": "off", "server": "rea" }
{ "action": "on", "server": "rea" }
```

## 保护机制

`wincu`（操控其他窗口）和 `ui-hands`（操控 DSH 宿主窗口）是桌面自动化主通道，`off` 会被拒绝；确实要关必须显式传 `force: true`。

## 工作原理

1. 通过宿主 `pluginManager.listPlugins()` 发现所有 `@deepseek-ai/dsh-mcp-client` 实例。
2. 读取 profile 的 `cordis.patch.yml` 把 patch id 映射回 `serverName`。
3. 调 `pluginManager.setPluginEnabled(entryId, enabled)` 切换实例；宿主立即 reload 对应 MCP client，工具注册/注销随之生效，无需重启。

不修改插件源码、不写 lockfile、不卸载任何包。

## 兼容性

- 实测宿主：DSH 0.2.2-rc.1（Windows x64 / Node 24.21.0）
- 依赖宿主服务：`tools`、`pluginManager`（`setPluginEnabled` / `listPlugins`）、`webServer`（面板 JSON API）
- 浏览器半侧通过 `dsh.client.inject` 注册 `sidebar.panellist` / `main` 槽位（`exports[""]./client` 由 `package.json` 的 `./client` 导出提供）
- 宿主没有单工具级 schema 门控（`toolPolicies` / `allowTools` 等均不存在），所以本插件做的是 **MCP server 级**按需启停。

## 限制

- 只管理 `@deepseek-ai/dsh-mcp-client` 实例；内置工具（pwsh、read、write、memory 等）不在范围内。
- 被禁用的 server 在重新 `on` 之前，其工具不会出现在新请求里（已展开的当前会话上下文可能仍显示旧 schema，直到下一轮/新会话）。
- 不是安全边界：`off` 只是不把 schema 给模型，不是访问控制。

## 开发

```bash
npm test        # node --test test/
```

## License

MIT


## English

**dsh-demand-mcp** lets a DeepSeek Harness (DSH) model see heavy MCP servers only when needed. It toggles MCP client instances through the host `pluginManager` service, so their tool schemas leave the next request without uninstalling anything or restarting DSH.

### Install

```bash
dsh plugin --profile <profile> add https://github.com/Cx330hug/dsh-demand-mcp
```

### Web GUI

A "MCP 开关" entry appears in the sidebar. It lists all MCP servers and toggles them through `GET /demand-mcp/api/list` and `POST /demand-mcp/api/set`.

### Tool

`demand_mcp({ action: "list" | "off" | "on", server: string, force?: boolean })`

- `list` — list every `@deepseek-ai/dsh-mcp-client` instance and whether it is enabled.
- `off <server>` — disable that server; its tool schemas are dropped from the next request.
- `on <server>` — enable it again.
- `server` accepts `serverName` (`rea`, `wincu`, ...), patch id (`mcp-rea`) or entryId (`include:mcp-rea`).
- `wincu` and `ui-hands` are protected desktop automation channels; `off` requires `force: true`.

### Measured on DSH 0.2.2-rc.1 (Windows x64, Node 24.21.0)

Disabling the `rea` MCP server (229 tools, 281,443 chars) took the injected tool schema from 567 tools / 523,907 chars to 338 tools / 242,006 chars (−53.8%), with no restart and no new compatibility errors.

### Scope

- MCP client instances only; built-in tools (pwsh, read, write, memory, ...) are out of scope.
- Host versions without per-tool schema gating are supported; this plugin operates at MCP-server granularity.
- Not a security boundary: `off` hides schemas from the model, it does not block calls made by other means.

MIT License.