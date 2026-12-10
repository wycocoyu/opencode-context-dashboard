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

High-density context, throughput, cache, compaction, model-usage, and ChatGPT subscription observability for **OpenCode Desktop**, built on the official server plugin and `./gui-experimental` surfaces.<br>
Composer pills show live context, output speed, cache hit rate, and quota. Popovers and the side panel carry the richer AGY-inspired dashboard.

[![Status](https://img.shields.io/badge/status-context%20metrics%20beta-22c55e?style=flat-square&labelColor=252936)](#current-status)
[![Verified](https://img.shields.io/badge/verified%20host-OpenCode%202.5.1-83d8b9?style=flat-square&labelColor=252936)](#requirements)
[![Sister Project](https://img.shields.io/badge/sister%20project-agy--context--dashboard-91adff?style=flat-square&labelColor=252936)](https://github.com/wycocoyu/agy-context-dashboard)
[![License](https://img.shields.io/badge/license-MIT-d4d9e6?style=flat-square&labelColor=252936)](#license)

</div>

## Current Status

Implemented and physically verified on OpenCode Desktop `2.5.1`:

- **Composer pills**: compact context, output-speed, cache-hit, and ChatGPT-quota indicators above the input box.
- **Context popover and panel**: exact context use from OpenCode's experimental context-usage endpoint when available, with a segmented composition breakdown, system/tool rows, compaction trigger, reserve, and a request-assembly estimate as fallback.
- **Throughput**: input/output token counts, effective input throughput, TTFT, decode and end-to-end output speed, session decode, peak decode, and TTFT P50. Short buffered bursts are excluded from decode-speed display instead of producing implausible spikes.
- **Cache and compaction**: last-request and session cache hit rates, cache read/write totals, compaction count, duration, status, and pre-compaction estimate.
- **Sessions and models**: current session-family totals across the main session and subagents, a session list, request history, per-model aggregates, and OpenCode lifetime insights.
- **ChatGPT quota**: plan, rate-limit meters, reset time, login state, credits, manual refresh, failure preservation, and live RPC updates.
- **Context-window strategy**: optional ChatGPT input-cap selection for OpenAI models, with `272k`, `500k`, subscription-default, backend-maximum, and inherit modes.
- **Chinese and English UI**: plugin copy follows the OpenCode interface language with built-in `en` and `zh` catalogs.
- **Hot reload**: rebuilding `dist/gui-experimental.cjs` or the server output triggers OpenCode's normal plugin reload path.

## Context And Metrics

OpenCode `2.5.x` exposes exact per-session context usage through `experimental.session.contextUsage`. The GUI reads that endpoint directly for the active server and uses it for measured input tokens, input limit, compaction trigger, reserve, cache counters, context buckets, and compaction count. When the endpoint is unavailable, the server plugin falls back to a privacy-preserving estimate captured at request assembly time.

The server plugin observes session lifecycle, step start/first-token/stream/end/failure, usage, and compaction events. Detailed event metrics are scoped to the current OpenCode project location, while the Insights view reads OpenCode's server-wide lifetime statistics. Per-session token and cost totals follow OpenCode's cumulative usage updates, so they can include history from before plugin installation; request rows, speeds, and plugin-observed model aggregates cover only model steps seen by this plugin. It stores only aggregate numeric metrics, model/agent names, status, timestamps, labels such as tool or file names, and whitelisted context categories. Message text, access tokens, refresh tokens, account ids, email addresses, and credential material are not exposed through RPC or persisted by the plugin.

Decode speed is a streaming measurement after the first token and ends at the provider response-body boundary, so local tool execution does not dilute the model decode rate. Following the quality guard used by AGY Context Dashboard, samples with less than one second of streaming or fewer than thirty generated tokens do not contribute a decode rate. End-to-end speed remains visible separately. If the plugin starts in the middle of a step, it does not invent end-to-end timing.

## ChatGPT Context Windows

OpenCode's context-usage endpoint measures **input tokens against the input budget**, not against the whole model window. For current ChatGPT-sign-in GPT models the usual OpenAI subscription-client budgets are:

| Input budget | Output budget | Total window |
| ---: | ---: | ---: |
| 272k | 128k | 400k |
| 500k | 128k | 628k |

Astra models use the 272k subscription input cap even when their version number would otherwise qualify for 500k. Upstream OpenCode documents these as subscription-usage caps rather than hard backend limits. The backend catalog exposes roughly 922k input and 1.05M total context for current GPT models, but using that window can consume a ChatGPT plan much faster.

The side panel offers these runtime strategies:

- **OpenCode default**: leave host and user-configured limits unchanged.
- **Subscription**: apply the official subscription-family rule, Astra 272k and eligible Sol/Terra or newer non-Astra models 500k.
- **272k input**: force eligible OpenAI GPT chat models to 272k input / 400k total where the source model supports it.
- **500k input**: force eligible OpenAI GPT chat models to 500k input / 628k total where the source model supports it.
- **Backend max**: restore the catalog maximum, currently about 922k input / 1.05M total for current GPT models.

The strategy applies only to ChatGPT OAuth sign-in methods, not API keys. It is a runtime model transform rather than a rewrite of `opencode.json`. Explicit per-model `limit` overrides in user configuration still win and are marked as config overrides. The setting is stored per OpenCode project location. It affects future model resolution in existing and new sessions. A request already in flight keeps the window it was sent with.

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

Restart OpenCode Desktop if it was already running before the first install. After installation, open a session and look for the `CTX`, `OUT`, `HIT`, and `GPT` pills above the composer. Click a pill for its popover, then choose **Open dashboard** (or **Open details** in the quota popover) for the side panel. You can also open the panel through the session panel menu, `/context`, or `/quota`.

For development, keep the symlink pointed at the checkout and run:

```sh
npm run build
```

OpenCode watches the plugin files and reloads changed server and GUI parts.

## Verification

```sh
npm run check
```

This runs both TypeScript configurations, builds server and GUI artifacts, and runs the deterministic Node test suite. The suite covers context-policy mapping and persistence, metrics aggregation, compaction accounting, throughput quality guards, bilingual catalog parity, wham payload parsing, window selection, credential-material redaction, quota snapshot persistence, unsupported sign-in behavior, refresh failure preservation, throttle behavior, and a runtime smoke test of the built Desktop GUI bundle.

`npm pack` runs `prepack`, rebuilds the artifacts, and produces a tarball containing only the package metadata, README, references, declarations, server runtime, and prebuilt GUI bundle.

## Architecture

- `src/index.ts` owns the OpenCode server plugin lifecycle, event subscription, hooks, RPC registration, and model-transform registration.
- `src/credentials.ts` resolves the active OpenAI-family OAuth connection through OpenCode's integration API.
- `src/openai.ts` performs the wham usage request and sanitizes network/API failures.
- `src/store.ts` owns the quota snapshot, persistence, refresh coalescing, and failure preservation.
- `src/metrics-store.ts` derives session, request, cache, throughput, compaction, and model metrics without retaining message text.
- `src/context-estimate.ts` estimates request composition at assembly time as a fallback to exact host context usage.
- `src/context-policy.ts` and `src/context-policy-store.ts` implement ChatGPT context-cap rules and runtime model transforms.
- `src/shared/quota.ts` and `src/shared/metrics.ts` define whitelisted data shapes and shared metric helpers.
- `src/shared/rpc.ts` defines the RPC contract consumed by Desktop and external clients.
- `gui/index.tsx` wires plugin state, RPC events, exact host endpoints, composer pills, commands, and panels.
- `gui/metrics.tsx`, `gui/policy.tsx`, and `gui/quota.tsx` implement the dashboard surfaces.

The server runtime intentionally has no production npm dependencies. `Plugin.define` and `Rpc.define` are identity/validation helpers, so the emitted server keeps only plain plugin and contract objects. Desktop host modules such as Solid and `@opencode/plugin/gui` remain external in the GUI bundle, avoiding a duplicate host runtime.

## License

MIT

---

<a id="readme-zh-cn"></a>

# OpenCode Context Dashboard（中文说明）

面向 **OpenCode Desktop** 的高密度上下文、吞吐、缓存、压缩、模型用量与 ChatGPT 订阅观测插件，基于官方 server plugin 与 `./gui-experimental` 桌面插件体系。<br>
输入框胶囊展示实时上下文、输出速度、缓存命中率和额度，悬浮卡与侧栏承载更完整的 AGY 风格仪表盘。

## 当前状态

已在 OpenCode Desktop `2.5.1` 上实机验证：

- **输入框胶囊**：在输入区上方显示上下文、输出速度、缓存命中率与 ChatGPT 额度。
- **上下文悬浮卡与面板**：优先使用 OpenCode experimental context-usage 接口的精确数据，展示分段构成、系统提示词、工具定义、压缩触发线、预留和压缩次数；接口不可用时退回请求组装估算。
- **吞吐**：输入 / 输出 Token、有效输入速度、首 Token、解码速度、端到端速度、会话解码、峰值解码和首 Token P50。短突发样本不会伪装成异常高的解码速度。
- **缓存与压缩**：上次请求与会话级缓存命中率、读写总量、压缩次数、耗时、状态和压缩前估算。
- **会话与模型**：主会话 + 子 Agent 会话族汇总、会话列表、请求历史、按模型聚合和 OpenCode 全局洞察。
- **ChatGPT 额度**：订阅计划、速率窗口、重置时间、登录状态、Credits、手动刷新、失败保留和 RPC 实时更新。
- **上下文窗口策略**：可为 ChatGPT 签入的 OpenAI 模型选择 `272k`、`500k`、订阅默认、后端最大或继承模式。
- **中英文界面**：插件内置 `en` 与 `zh` 文案，并跟随 OpenCode 界面语言切换。
- **热更新**：重新构建 `dist/gui-experimental.cjs` 或 server 输出后，OpenCode 会走原生插件重载链路。

## 上下文与指标

OpenCode `2.5.x` 通过 `experimental.session.contextUsage` 提供单会话精确上下文用量。GUI 直接对当前 server 调用该接口，读取实测输入 Token、输入上限、压缩触发线、预留、缓存计数、构成分桶和压缩次数。接口不可用时，server plugin 使用请求组装阶段捕获的隐私保护估算。

server plugin 观测会话生命周期、step 开始 / 首 Token / 流式结束 / 结束 / 失败、usage 与压缩事件。详细事件指标按当前 OpenCode 项目位置隔离，Insights 视图读取 server 级生命周期统计。单会话 Token 与成本总量跟随 OpenCode 的累计 usage 更新，可能包含插件安装前的历史；请求明细、速度与插件观测的按模型聚合只覆盖插件看到的模型步骤。它只持久化并暴露聚合数值、模型与 Agent 名、状态、时间戳、工具或文件名等白名单标签。对话正文、access token、refresh token、account id、邮箱与凭据材料不会通过 RPC 暴露，也不会写入插件快照。

解码速度按首 Token 之后的流式阶段计算，并以提供商响应正文结束为边界，本地工具执行时间不会稀释模型解码速度。参考 AGY Context Dashboard 的质量门禁，流式时间不足 1 秒或生成 Token 少于 30 的样本不参与解码速度展示，端到端速度仍单独显示。插件在 step 中途启动时不会伪造端到端耗时。

## ChatGPT 上下文窗口

OpenCode 的 context-usage 接口把**输入 Token 对输入预算**进行比较，而不是对模型总窗口比较。当前 ChatGPT 签入 GPT 模型常见的订阅客户端预算是：

| 输入预算 | 输出预算 | 总窗口 |
| ---: | ---: | ---: |
| 272k | 128k | 400k |
| 500k | 128k | 628k |

Astra 模型即使版本号达到 6.2，也仍使用 272k 订阅输入上限。OpenCode 上游将这些值定义为订阅用量保护，不是后端硬限制。当前 GPT 模型的后端 catalog 约为 922k 输入与 1.05M 总窗口，但使用最大窗口可能显著加快套餐额度消耗。

侧栏提供这些运行时策略：

- **OpenCode 默认**：不改动宿主与用户配置上限。
- **订阅默认**：Astra 272k，符合条件的 Sol/Terra 或更新非 Astra 模型 500k。
- **272k 输入**：在源模型支持时，把符合条件的 OpenAI GPT 聊天模型设为 272k 输入 / 400k 总窗口。
- **500k 输入**：在源模型支持时，把符合条件的 OpenAI GPT 聊天模型设为 500k 输入 / 628k 总窗口。
- **后端最大**：恢复 catalog 上限，当前 GPT 模型约为 922k 输入 / 1.05M 总窗口。

策略只作用于 ChatGPT OAuth 登录方式，不影响 API key。它通过运行时 model transform 生效，不改写 `opencode.json`。用户配置里显式的单模型 `limit` 仍优先，并会在面板中标记为配置覆盖。策略按 OpenCode 项目位置保存。已有会话和新会话的后续模型解析都会使用新窗口，已经发出的请求仍保留发送时窗口。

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

如果首次安装前 OpenCode Desktop 已在运行，请重启 Desktop。安装后打开任意会话，在输入框上方找到 `CTX`、`OUT`、`HIT` 和 `GPT` 胶囊。点击任一胶囊打开悬浮卡，再选择 **打开仪表盘**（额度悬浮卡为 **打开详情**）打开侧栏。也可以通过会话面板菜单、`/context` 或 `/quota` 命令打开。

开发时保持符号链接指向源码 checkout，并运行：

```sh
npm run build
```

OpenCode 会监听插件文件并重载变更后的 server 与 GUI 部件。

## 验证

```sh
npm run check
```

该命令运行两套 TypeScript 检查、构建 server 与 GUI 产物，并执行确定性 Node 测试。覆盖上下文策略映射与持久化、指标聚合、压缩记账、吞吐质量门禁、中英文文案一致性、wham 响应解析、窗口选择、凭据材料脱敏、额度快照持久化、不支持登录路径、失败保留、节流行为，以及 Desktop GUI 构建产物运行时 smoke test。

`npm pack` 会先执行 `prepack` 重新构建，再生成只包含 package 元数据、README、references、类型声明、server 运行时与预构建 GUI bundle 的 tarball。

## 架构

- `src/index.ts`：OpenCode server plugin 生命周期、事件订阅、hook、RPC 注册与 model transform 注册。
- `src/credentials.ts`：通过 OpenCode integration API 解析 OpenAI 系列 OAuth 连接。
- `src/openai.ts`：请求 wham usage 端点并清洗网络/API 错误。
- `src/store.ts`：额度快照、持久化、刷新合并与失败保留。
- `src/metrics-store.ts`：在不保留对话正文的前提下派生会话、请求、缓存、吞吐、压缩与模型指标。
- `src/context-estimate.ts`：在请求组装阶段估算上下文构成，作为宿主精确数据的退路。
- `src/context-policy.ts` 与 `src/context-policy-store.ts`：实现 ChatGPT 上下文上限规则与运行时 model transform。
- `src/shared/quota.ts` 与 `src/shared/metrics.ts`：定义白名单数据形状与共享指标辅助函数。
- `src/shared/rpc.ts`：Desktop 与外部客户端共用的 RPC 格式约定。
- `gui/index.tsx`：连接插件状态、RPC 事件、宿主精确接口、输入框胶囊、命令与面板。
- `gui/metrics.tsx`、`gui/policy.tsx` 与 `gui/quota.tsx`：实现仪表盘各展示面。

server 运行时不携带生产 npm 依赖。`Plugin.define` 与 `Rpc.define` 本质是 identity/validation helper，因此构建后的 server 只保留普通 plugin 与 RPC 对象。Solid 与 `@opencode/plugin/gui` 等 Desktop 宿主模块在 GUI bundle 中保持 external，避免打包第二份宿主运行时。

## 开源协议

MIT
