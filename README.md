> ### 中文用户提示：划到下方即可直接查看完整简体中文说明
>
> #### （[**点此直达本页中文部分 ↓**](#readme-zh-cn)）

<div align="center">

[![English](https://img.shields.io/badge/Language-English-2563eb?style=for-the-badge)](#readme-en)
[![简体中文（本页下滑直达）](https://img.shields.io/badge/%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-%E6%9C%AC%E9%A1%B5%E4%B8%8B%E6%BB%91%E7%9B%B4%E8%BE%BE-ea580c?style=for-the-badge)](#readme-zh-cn)

</div>

<a id="readme-en"></a>

<div align="center">

# OpenCode Context Dashboard

ChatGPT subscription quota observability for **OpenCode Desktop**, built on the official server plugin and `./gui-experimental` surfaces.<br>
The first release slice shows quota in the composer pill, a rich popover, and a side panel. The broader context-composition dashboard is still planned.

[![Status](https://img.shields.io/badge/status-MVP%20quota%20slice-22c55e?style=flat-square&labelColor=252936)](#current-status)
[![Verified](https://img.shields.io/badge/verified%20host-OpenCode%202.5.1-83d8b9?style=flat-square&labelColor=252936)](#requirements)
[![Sister Project](https://img.shields.io/badge/sister%20project-agy--context--dashboard-91adff?style=flat-square&labelColor=252936)](https://github.com/wycocoyu/agy-context-dashboard)
[![License](https://img.shields.io/badge/license-MIT-d4d9e6?style=flat-square&labelColor=252936)](#license)

</div>

## Current Status

Implemented and physically verified on OpenCode Desktop `2.5.1`:

- **Composer pill**: a compact `GPT 86% 7d` style indicator above the input box. It selects the tightest non-review subscription window and changes tone as remaining quota drops.
- **Popover**: click the pill for plan, rate-limit meters, reset time, login state, credits, manual refresh, and an entry to the detail panel.
- **Side panel**: full quota details, account/model availability, diagnostics, last success time, and manual refresh.
- **Server plugin + RPC**: typed `snapshot` and `refresh` methods plus a `changed` event for live GUI updates.
- **Refresh behavior**: startup refresh, five-minute polling, credential-change refresh, and throttled post-turn refresh. Failed refreshes preserve the last successful quota snapshot.
- **Hot reload**: rebuilding `dist/gui-experimental.cjs` or the server output triggers OpenCode's normal plugin reload path.

The context occupancy, token throughput, cache hit rate, compaction, and sub-agent dashboard described by the project name are **not implemented yet**. This repository currently ships the ChatGPT quota MVP slice only.

## How It Reads Quota

The server plugin uses OpenCode's integration API to resolve the active OpenAI-family OAuth login. It never reads OpenCode's credential database directly. For compatible OAuth logins it calls:

```text
https://chatgpt.com/backend-api/wham/usage
```

The request sends the OAuth access token as a bearer token and, when available, the ChatGPT account id extracted from the token claims. The plugin recognizes OpenCode's `chatgpt-token-sharing` sign-in as unsupported because that token is scoped to `api.openai.com` rather than the ChatGPT quota endpoint.

Only whitelisted display data leaves the server plugin: plan label, quota percentages, window/reset timestamps, credit state, model availability, integration metadata, and sanitized error status. Access tokens, refresh tokens, account ids, email addresses, message content, and unknown response fields are not exposed through RPC or persisted in the plugin snapshot.

## Requirements

- OpenCode Desktop/server `2.5.1` or later. `2.5.1` is the only physically verified host version so far.
- An active OpenAI OAuth login in OpenCode. API keys do not expose ChatGPT subscription quota.
- Node.js `22.13` or later for building from source.

## Install From Source

Clone and build the plugin:

```sh
git clone https://github.com/wycocoyu/opencode-context-dashboard.git
cd opencode-context-dashboard
npm install
npm run build
```

Then make OpenCode load it globally. Either symlink it into the global plugin directory:

```sh
mkdir -p ~/.config/opencode/plugins
ln -s "$PWD" ~/.config/opencode/plugins/opencode-context-dashboard
```

Or add the absolute path to `plugins` in `~/.config/opencode/opencode.json`:

```json
{
  "plugins": ["/absolute/path/to/opencode-context-dashboard"]
}
```

Restart OpenCode Desktop if it was already running before the first install. After installation, open a session and look for the `GPT …` pill above the composer. Click it for the popover, then choose **Open details** for the side panel. You can also open the panel through the session panel menu or the `/quota` command.

For development, keep the symlink pointed at the checkout and run:

```sh
npm run build
```

OpenCode watches the plugin files and reloads changed server and GUI parts.

## Verification

```sh
npm run check
```

This runs both TypeScript configurations, builds server and GUI artifacts, and runs the deterministic Node test suite. The suite covers wham payload parsing, window selection, credential-material redaction, snapshot persistence, token-sharing unsupported behavior, refresh failure preservation, throttle behavior, and a runtime smoke test of the built Desktop GUI bundle.

`npm pack` runs `prepack`, rebuilds the artifacts, and produces a tarball containing only the package metadata, README, references, declarations, server runtime, and prebuilt GUI bundle.

## Architecture

- `src/index.ts` owns the OpenCode server plugin lifecycle.
- `src/credentials.ts` resolves the active OpenAI-family OAuth connection through OpenCode's integration API.
- `src/openai.ts` performs the wham usage request and sanitizes network/API failures.
- `src/store.ts` owns the current snapshot, persistence, refresh coalescing, and failure preservation.
- `src/shared/quota.ts` parses and whitelists the quota payload.
- `src/shared/rpc.ts` defines the RPC contract consumed by Desktop and external clients.
- `gui/index.tsx` implements the composer pill, custom popover, side panel, menu item, command, and styles.

The server runtime intentionally has no production npm dependencies. `Plugin.define` and `Rpc.define` are identity/validation helpers, so the emitted server keeps only plain plugin and contract objects. Desktop host modules such as Solid and `@opencode/plugin/gui` remain external in the GUI bundle, avoiding a duplicate host runtime.

## License

MIT

---

<a id="readme-zh-cn"></a>

# OpenCode Context Dashboard（中文说明）

面向 **OpenCode Desktop** 的 ChatGPT 订阅额度观测插件，基于官方 server plugin 与 `./gui-experimental` 桌面插件体系。<br>
首个实现切片已经提供输入框胶囊、悬浮详情卡与侧栏面板。完整上下文构成仪表盘仍在规划中。

## 当前状态

已在 OpenCode Desktop `2.5.1` 上实机验证：

- **输入框胶囊**：在输入区上方显示类似 `GPT 86% 7d` 的紧凑额度状态，自动选择最紧张的非 Code Review 订阅窗口，并按剩余额度切换颜色。
- **悬浮详情卡**：点击胶囊查看订阅计划、速率窗口进度、重置时间、登录状态、Credits、手动刷新与详情面板入口。
- **侧栏面板**：展示完整额度、账号与模型可用性、诊断信息、上次成功时间和手动刷新。
- **Server plugin + RPC**：提供类型化的 `snapshot`、`refresh` 方法与 `changed` 事件，供 Desktop GUI 实时更新。
- **刷新策略**：启动刷新、五分钟轮询、凭据变化刷新，以及对话 step 后的节流刷新。刷新失败时保留最近一次成功的额度快照。
- **热更新**：重新构建 `dist/gui-experimental.cjs` 或 server 输出后，OpenCode 会走原生插件重载链路。

项目名所指的上下文占用、Token 吞吐、缓存命中率、压缩事件与子 Agent 仪表盘**尚未实现**。当前仓库交付的是 ChatGPT 额度 MVP 切片。

## 额度读取方式

server plugin 通过 OpenCode integration API 解析当前 OpenAI 系列 OAuth 登录，不直接读取 OpenCode 凭据数据库。对兼容 OAuth 登录请求：

```text
https://chatgpt.com/backend-api/wham/usage
```

请求使用 OAuth access token 作为 Bearer token，并在可用时从 token claims 提取 ChatGPT account id 放入请求头。插件会把 OpenCode 的 `chatgpt-token-sharing` 登录识别为不支持，因为该 token 的 scope 面向 `api.openai.com`，不适用于 ChatGPT 额度端点。

server plugin 只向外暴露白名单展示数据：订阅计划、额度百分比、窗口与重置时间、Credits 状态、模型可用性、integration 元数据和脱敏错误状态。access token、refresh token、account id、邮箱、对话正文和未知响应字段不会通过 RPC 暴露，也不会写入插件快照。

## 运行要求

- OpenCode Desktop/server `2.5.1` 或更高版本。目前只有 `2.5.1` 做过物理验证。
- OpenCode 中已有 OpenAI OAuth 登录。API key 不提供 ChatGPT 订阅额度。
- 从源码构建需要 Node.js `22.13` 或更高版本。

## 从源码安装

克隆并构建插件：

```sh
git clone https://github.com/wycocoyu/opencode-context-dashboard.git
cd opencode-context-dashboard
npm install
npm run build
```

然后让 OpenCode 全局加载它。可以链接到全局插件目录：

```sh
mkdir -p ~/.config/opencode/plugins
ln -s "$PWD" ~/.config/opencode/plugins/opencode-context-dashboard
```

也可以把绝对路径加入 `~/.config/opencode/opencode.json` 的 `plugins`：

```json
{
  "plugins": ["/absolute/path/to/opencode-context-dashboard"]
}
```

如果首次安装前 OpenCode Desktop 已在运行，请重启 Desktop。安装后打开任意会话，在输入框上方找到 `GPT …` 胶囊。点击它打开悬浮卡，再选择 **Open details** 打开侧栏详情。也可以通过会话面板菜单或 `/quota` 命令打开。

开发时保持符号链接指向源码 checkout，并运行：

```sh
npm run build
```

OpenCode 会监听插件文件并重载变更后的 server 与 GUI 部件。

## 验证

```sh
npm run check
```

该命令运行两套 TypeScript 检查、构建 server 与 GUI 产物，并执行确定性 Node 测试。覆盖 wham 响应解析、窗口选择、凭据材料脱敏、快照持久化、token-sharing 不支持路径、失败保留、节流行为，以及 Desktop GUI 构建产物运行时 smoke test。

`npm pack` 会先执行 `prepack` 重新构建，再生成只包含 package 元数据、README、references、类型声明、server 运行时与预构建 GUI bundle 的 tarball。

## 架构

- `src/index.ts`：OpenCode server plugin 生命周期。
- `src/credentials.ts`：通过 OpenCode integration API 解析 OpenAI 系列 OAuth 连接。
- `src/openai.ts`：请求 wham usage 端点并清洗网络/API 错误。
- `src/store.ts`：快照状态、持久化、刷新合并与失败保留。
- `src/shared/quota.ts`：解析并白名单化额度响应。
- `src/shared/rpc.ts`：Desktop 与外部客户端共用的 RPC 格式约定。
- `gui/index.tsx`：输入框胶囊、自定义悬浮卡、侧栏面板、菜单项、命令与样式。

server 运行时不携带生产 npm 依赖。`Plugin.define` 与 `Rpc.define` 本质是 identity/validation helper，因此构建后的 server 只保留普通 plugin 与 RPC 对象。Solid 与 `@opencode/plugin/gui` 等 Desktop 宿主模块在 GUI bundle 中保持 external，避免打包第二份宿主运行时。

## 开源协议

MIT
