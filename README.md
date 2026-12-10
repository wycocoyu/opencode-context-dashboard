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

A high-density context composition, token throughput, cache hit rate, and session insights plugin for **OpenCode Desktop** (`./gui-experimental`).<br>
Designed to bring a compact composer pill beside the input box, a rich hover card, and a multi-view side panel without cluttering your workspace.

[![Status](https://img.shields.io/badge/status-WIP%20%2F%20Placeholder-f59e0b?style=flat-square&labelColor=252936)](#status)
[![Target](https://img.shields.io/badge/OpenCode%20Desktop-2.2.0%2B%20(%2Fgui--experimental)-83d8b9?style=flat-square&labelColor=252936)](#architecture)
[![Sister Project](https://img.shields.io/badge/sister%20project-agy--context--dashboard-91adff?style=flat-square&labelColor=252936)](https://github.com/wycocoyu/agy-context-dashboard)
[![License](https://img.shields.io/badge/license-MIT-d4d9e6?style=flat-square&labelColor=252936)](#license)

</div>

> [!NOTE]
> **Status**: This repository is currently a **placeholder / early planning repo**. No runnable plugin build has been published yet. Implementation will follow after design validation.

## Why This Exists

Most existing OpenCode context plugins focus on TUI slash commands or text-heavy sidebar tables. **OpenCode Context Dashboard** aims to bring the polished, high-density visual experience of [agy-context-dashboard](https://github.com/wycocoyu/agy-context-dashboard) into **OpenCode Desktop** via its official `./gui-experimental` plugin surface:

- **Compact Composer Pill**: Minimal, scannable pill beside/above the input box showing context occupancy, cache hit rate, and throughput at a glance.
- **Segmented Context Bar & Hover Card**: Color-coded breakdown of system prompt, tool schemas, user/assistant turns, reasoning, and tool outputs, plus auto-compaction threshold markers.
- **Side Panel Dashboard**: Session timeline, per-step request composition, sub-agent tree inspection, and historical usage analytics.
- **Theme & Locale Adaptive**: Clean integration with OpenCode Desktop light/dark themes and multi-language UI.

## Architecture (Planned)

- **Host Integration**: OpenCode Desktop `2.2.0+` (`@opencode/plugin/gui`, `./gui-experimental` subpath export).
- **UI Surfaces**: Composer pill slot, side-panel tab, and dedicated settings page inside OpenCode Desktop.
- **Data Source**: Local OpenCode session/message/token telemetry with zero external prompt exfiltration.

## License

MIT

---

<a id="readme-zh-cn"></a>

# OpenCode Context Dashboard（中文说明）

面向 **OpenCode Desktop**（`./gui-experimental`）的高密度上下文构成、Token 吞吐、缓存命中率与会话洞察插件。<br>
旨在把输入框旁紧凑胶囊条、分项染色悬浮详情卡与多视图侧栏面板带入 OpenCode 桌面端。

> [!NOTE]
> **当前状态**：本仓库目前为**早期占坑与规划阶段**，尚未发布可运行版本，功能实现将在方案细化后推进。

## 项目定位

现有 OpenCode 上下文插件大多以 TUI 命令或纯文字列表为主。**OpenCode Context Dashboard** 计划参考同系列项目 [agy-context-dashboard](https://github.com/wycocoyu/agy-context-dashboard) 的高密度视觉与交互设计，基于 OpenCode Desktop 官方 `./gui-experimental` 插件体系打造更精致的桌面端体验：

- **输入框紧凑胶囊**：在输入区旁提供高密度胶囊状态条，一眼看清上下文占用、缓存命中率与输出速率。
- **分段进度条与悬浮详情卡**：按系统提示词、工具定义、对话轮次、推理过程、工具输出分项染色展示，并标出自动压缩触发线。
- **侧栏洞察面板**：支持会话时间轴、按 Step 拆解请求组装构成、子 Agent 编队树与历史用量统计。
- **主题与多语言自适应**：贴合 OpenCode Desktop 原生明暗主题与多语言界面。

## 规划架构

- **宿主接入**：OpenCode Desktop `2.2.0+`（`@opencode/plugin/gui` 与 `./gui-experimental` 导出入口）。
- **界面形态**：输入框胶囊插槽、侧栏面板 Tab 与桌面端独立设置页。
- **数据来源**：仅读取本地 OpenCode 会话与 Token 统计数据，不向外部上传对话正文。

## 开源协议

MIT
