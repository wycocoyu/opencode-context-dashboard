import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import {
  Command,
  ComposerPill,
  MenuItem,
  Panel,
  Plugin,
  Style,
  type ComposerPillMenuProps,
  type ComposerPillProps,
  type Command as CommandContribution,
  type MenuItem as MenuItemContribution,
  type Panel as PanelContribution,
  type SessionRef,
} from "@opencode/plugin/gui"
import { DashboardRpc } from "../src/shared/rpc.js"
import { isContextStrategy } from "../src/context-policy.js"
import type { ContextPolicySnapshot } from "../src/context-policy-store.js"
import type { MetricsSnapshot } from "../src/shared/metrics.js"
import type { QuotaSnapshot } from "../src/shared/quota.js"
import type { ContextUsageInfo, ModelListRow, SessionStatsInfo } from "./api-types.js"
import {
  CachePopover,
  ContextPopover,
  DashboardPanel,
  SpeedPopover,
  cachePillView,
  contextPillView,
  speedPillView,
} from "./metrics.js"
import { QuotaPopover, quotaPillView } from "./quota.js"
import type { DashboardPanelView, DashboardState } from "./state.js"
import { en, zh } from "./i18n/index.js"
import { STYLE } from "./styles.js"

const PANEL_ID = "context-dashboard"
const PANEL_KEY = `opencode-context-dashboard:${PANEL_ID}`
type QuotaOutput = { readonly snapshot: QuotaSnapshot }
type MetricsOutput = { readonly metrics: MetricsSnapshot }
type PolicyOutput = { readonly policy: ContextPolicySnapshot }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function isQuotaOutput(value: unknown): value is QuotaOutput {
  return isRecord(value) && isRecord(value.snapshot)
}

function isMetricsOutput(value: unknown): value is MetricsOutput {
  return isRecord(value) && isRecord(value.metrics)
}

function isPolicyOutput(value: unknown): value is PolicyOutput {
  return isRecord(value) && isRecord(value.policy)
}

function shortError(error: unknown, fallback: string): string {
  return (error instanceof Error ? error.message : fallback).slice(0, 180)
}

type ExperimentalSessionApi = {
  readonly contextUsage?: (
    input: { readonly sessionID: string; readonly topItems?: number; readonly includeText?: boolean },
    options?: { readonly signal?: AbortSignal },
  ) => Promise<ContextUsageInfo>
  readonly stats?: (
    input?: { readonly tools?: "none" | "summary" | "detail" },
    options?: { readonly signal?: AbortSignal },
  ) => Promise<SessionStatsInfo>
}

export default Plugin.define({
  i18n: { en, zh },
  setup(ctx) {
    const rpc = ctx.client.rpc(DashboardRpc)
    const [quota, setQuota] = createSignal<QuotaSnapshot>()
    const [quotaFailure, setQuotaFailure] = createSignal<string>()
    const [quotaRefreshing, setQuotaRefreshing] = createSignal(false)
    const [metrics, setMetrics] = createSignal<MetricsSnapshot>()
    const [metricsFailure, setMetricsFailure] = createSignal<string>()
    const [contextPolicy, setContextPolicy] = createSignal<ContextPolicySnapshot>()
    const [contextPolicyFailure, setContextPolicyFailure] = createSignal<string>()
    const [contextPolicySaving, setContextPolicySaving] = createSignal(false)
    const [contextUsages, setContextUsages] = createSignal<Readonly<Record<string, ContextUsageInfo>>>({})
    const [modelLimits, setModelLimits] = createSignal<Readonly<Record<string, ModelListRow["limit"]>>>({})
    const [contextErrors, setContextErrors] = createSignal<Readonly<Record<string, string>>>({})
    const [contextLoading, setContextLoading] = createSignal<Readonly<Record<string, boolean>>>({})
    const [stats, setStats] = createSignal<SessionStatsInfo>()
    const [statsError, setStatsError] = createSignal<string>()
    const [statsLoading, setStatsLoading] = createSignal(false)
    const [view, setViewSignal] = createSignal<DashboardPanelView>("session")
    const [now, setNow] = createSignal(Date.now())
    const [contextNonce, setContextNonce] = createSignal(0)
    const [statsNonce, setStatsNonce] = createSignal(0)
    const contextRequests = new Map<string, Promise<void>>()

    function loadContextUsage(session: SessionRef): Promise<void> {
      const key = session.key
      const pending = contextRequests.get(key)
      if (pending) return pending
      const experimental = session.server.client.experimental as unknown as { session?: ExperimentalSessionApi } | undefined
      const api = experimental?.session?.contextUsage
      if (!api) {
        setContextErrors((current) => ({ ...current, [key]: ctx.t("dash.contextUnsupported") }))
        return Promise.resolve()
      }
      setContextLoading((current) => ({ ...current, [key]: true }))
      const request = (async () => {
        try {
          const usage = await api({ sessionID: session.id, topItems: 6, includeText: false }, { signal: ctx.signal })
          if (ctx.signal.aborted) return
          setContextUsages((current) => ({ ...current, [key]: usage }))
          setContextErrors((current) => {
            const next = { ...current }
            delete next[key]
            return next
          })
        } catch (error) {
          if (!ctx.signal.aborted) {
            setContextErrors((current) => ({ ...current, [key]: shortError(error, ctx.t("dash.contextUnavailable")) }))
          }
        } finally {
          contextRequests.delete(key)
          if (!ctx.signal.aborted) setContextLoading((current) => ({ ...current, [key]: false }))
        }
      })()
      contextRequests.set(key, request)
      return request
    }

    async function loadQuota() {
      try {
        const output = (await rpc.snapshot({})) as QuotaOutput
        if (!ctx.signal.aborted) {
          setQuota(output.snapshot)
          setQuotaFailure(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) setQuotaFailure(shortError(error, "Quota RPC is unavailable"))
      }
    }

    async function loadMetrics() {
      try {
        const output = (await rpc.metrics({})) as MetricsOutput
        if (!ctx.signal.aborted) {
          setMetrics(output.metrics)
          setMetricsFailure(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) setMetricsFailure(shortError(error, "Metrics RPC is unavailable"))
      }
    }

    async function loadPolicy() {
      try {
        const output = (await rpc.contextPolicy({})) as PolicyOutput
        if (!ctx.signal.aborted) {
          setContextPolicy(output.policy)
          setContextPolicyFailure(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) setContextPolicyFailure(shortError(error, "Context policy RPC is unavailable"))
      }
    }

    async function setPolicy(strategy: string) {
      if (!isContextStrategy(strategy) || contextPolicySaving()) return
      setContextPolicySaving(true)
      try {
        const output = (await rpc.setContextPolicy({ strategy })) as PolicyOutput
        if (!ctx.signal.aborted) {
          setContextPolicy(output.policy)
          setContextPolicyFailure(undefined)
          setContextNonce((value) => value + 1)
          void loadModelLimits()
        }
      } catch (error) {
        if (!ctx.signal.aborted) setContextPolicyFailure(shortError(error, "Context policy update failed"))
      } finally {
        if (!ctx.signal.aborted) setContextPolicySaving(false)
      }
    }

    async function refreshQuota() {
      if (quotaRefreshing()) return
      setQuotaRefreshing(true)
      try {
        const output = (await rpc.refresh({ reason: "manual" })) as QuotaOutput
        if (!ctx.signal.aborted) {
          setQuota(output.snapshot)
          setQuotaFailure(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) setQuotaFailure(shortError(error, "Quota refresh failed"))
      } finally {
        if (!ctx.signal.aborted) setQuotaRefreshing(false)
      }
    }

    async function loadModelLimits() {
      const session = ctx.sessions.current()
      if (!session) return
      try {
        const result = await session.server.client.model.list({ types: ["chat"] }) as unknown
        const rows = Array.isArray(result) ? result : isRecord(result) && Array.isArray(result.data) ? result.data : []
        const next: Record<string, ModelListRow["limit"]> = {}
        for (const row of rows as readonly ModelListRow[]) {
          if (typeof row?.providerID === "string" && typeof row?.id === "string" && isRecord(row.limit)) {
            next[`${row.providerID}/${row.id}`] = row.limit
          }
        }
        if (!ctx.signal.aborted) setModelLimits(next)
      } catch {
        // boundary: older hosts may not expose the model list API to GUI plugins
      }
    }

    async function loadStats() {
      const session = ctx.sessions.current()
      if (!session) return
      const api = (session.server.client.experimental as unknown as { session?: ExperimentalSessionApi }).session?.stats
      if (!api) {
        setStatsError(ctx.t("dash.statsUnavailable"))
        return
      }
      setStatsLoading(true)
      try {
        const output = await api({ tools: "detail" })
        if (!ctx.signal.aborted) {
          setStats(output)
          setStatsError(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) setStatsError(shortError(error, "OpenCode statistics are unavailable"))
      } finally {
        if (!ctx.signal.aborted) setStatsLoading(false)
      }
    }

    function setView(next: DashboardPanelView) {
      setViewSignal(next)
    }

    function openDashboard(session: SessionRef | undefined = ctx.sessions.current()) {
      if (!session) return
      ctx.layout.open(PANEL_KEY, session, { tab: "select" })
    }

    const translate = (key: string, params?: Record<string, string | number | boolean>) => ctx.t(key, params)

    const state: DashboardState = {
      t: translate,
      quota,
      quotaFailure,
      quotaRefreshing,
      metrics,
      metricsFailure,
      contextPolicy,
      contextPolicyFailure,
      contextPolicySaving,
      contextUsage: (sessionKey) => (sessionKey ? contextUsages()[sessionKey] : undefined),
      modelLimit: (model) => (model ? modelLimits()[`${model.providerID}/${model.id}`] : undefined),
      contextError: (sessionKey) => (sessionKey ? contextErrors()[sessionKey] : undefined),
      contextLoading: (sessionKey) => (sessionKey ? contextLoading()[sessionKey] === true : false),
      stats,
      statsError,
      statsLoading,
      view,
      setView,
      now,
      refreshQuota,
      setContextPolicy: setPolicy,
      refreshContext: () => setContextNonce((value) => value + 1),
      refreshStats: () => setStatsNonce((value) => value + 1),
    }

    createEffect(() => {
      const session = ctx.sessions.current()
      const opened = session ? ctx.layout.side.opened(session) : false
      if (typeof document === "undefined") return
      document.documentElement.setAttribute("data-ocd-side-panel", opened ? "open" : "closed")
    })

    const contextRefreshKey = createMemo(() => {
      const snapshot = metrics()
      return `${ctx.router.path()}:${snapshot?.totals.steps ?? 0}:${snapshot?.totals.compactions ?? 0}:${contextNonce()}`
    })

    createEffect(() => {
      const session = ctx.sessions.current()
      const refreshKey = contextRefreshKey()
      void refreshKey
      if (!session?.id) return
      void loadContextUsage(session)
    })

    createEffect(() => {
      if (ctx.sessions.current()) void loadModelLimits()
    })

    let handledStatsNonce = -1
    createEffect(() => {
      const current = view()
      const nonce = statsNonce()
      if (current !== "insights" && current !== "models") return
      if (nonce === handledStatsNonce) return
      handledStatsNonce = nonce
      void loadStats()
    })

    ctx.add(Style, STYLE)
    ctx.add(Panel, (): PanelContribution => ({
      id: PANEL_ID,
      region: "side",
      width: 520,
      list: (input) => (input.open.includes(PANEL_ID) ? [{ id: PANEL_ID, title: ctx.t("dash.title") }] : []),
      render: (input) => <DashboardPanel state={state} session={input.session} />,
      mobile: { title: ctx.t("dash.context"), order: 30, kind: "menu", icon: "brain" },
    }))
    ctx.add(MenuItem, (): MenuItemContribution => ({
      id: "context-dashboard",
      menu: "session.panel",
      title: ctx.t("menu.dashboard"),
      icon: "brain",
      order: 30,
      run: () => {
        setView("session")
        openDashboard()
      },
    }))
    ctx.add(Command, (): CommandContribution => ({
      id: "context-dashboard",
      title: ctx.t("command.context.title"),
      description: ctx.t("command.context.description"),
      keywords: "context tokens cache speed throughput input output model insights 上下文 缓存 吞吐",
      group: "Session",
      section: "session",
      slash: { name: "context" },
      run: () => {
        setView("session")
        openDashboard()
      },
    }))
    ctx.add(Command, (): CommandContribution => ({
      id: "chatgpt-quota",
      title: ctx.t("command.quota.title"),
      description: ctx.t("command.quota.description"),
      keywords: "openai chatgpt quota rate limit subscription 额度 订阅",
      group: "Session",
      section: "session",
      slash: { name: "quota" },
      run: () => {
        setView("quota")
        openDashboard()
      },
    }))
    ctx.add(ComposerPill, {
      id: "context",
      order: 10,
      show: (input: ComposerPillProps) =>
        contextPillView(metrics(), state.contextUsage(input.session?.key), input.session?.id, translate, ctx.layout.side.opened(input.session)),
      menu: (input: ComposerPillMenuProps) => <ContextPopover state={state} close={() => input.close()} session={input.session} openDetails={openDashboard} />,
    })
    ctx.add(ComposerPill, {
      id: "speed",
      order: 11,
      show: (input: ComposerPillProps) => speedPillView(metrics(), input.session?.id, translate, ctx.layout.side.opened(input.session)),
      menu: (input: ComposerPillMenuProps) => <SpeedPopover state={state} close={() => input.close()} session={input.session} openDetails={openDashboard} />,
    })
    ctx.add(ComposerPill, {
      id: "cache",
      order: 12,
      show: (input: ComposerPillProps) =>
        cachePillView(state.contextUsage(input.session?.key), metrics(), input.session?.id, translate, ctx.layout.side.opened(input.session)),
      menu: (input: ComposerPillMenuProps) => <CachePopover state={state} close={() => input.close()} session={input.session} openDetails={openDashboard} />,
    })
    ctx.add(ComposerPill, {
      id: "quota",
      order: 20,
      show: (input: ComposerPillProps) => quotaPillView(quota(), quotaFailure(), translate, ctx.layout.side.opened(input.session)),
      menu: (input: ComposerPillMenuProps) => <QuotaPopover state={state} close={() => input.close()} session={input.session} openDetails={(session) => {
        setView("quota")
        openDashboard(session)
      }} />,
    })

    const timer = setInterval(() => {
      setNow(Date.now())
      void loadQuota()
      void loadMetrics()
      void loadPolicy()
    }, 5_000)
    const stopEvents: (() => void)[] = []
    try {
      stopEvents.push(rpc.events.on(
        "changed",
        (event) => {
          if (isQuotaOutput(event.data)) setQuota(event.data.snapshot)
        },
        { signal: ctx.signal },
      ))
      stopEvents.push(rpc.events.on(
        "contextPolicyChanged",
        (event) => {
          if (isPolicyOutput(event.data)) {
            setContextPolicy(event.data.policy)
            void loadModelLimits()
          }
        },
        { signal: ctx.signal },
      ))
      stopEvents.push(rpc.events.on(
        "metricsChanged",
        (event) => {
          if (isMetricsOutput(event.data)) setMetrics(event.data.metrics)
        },
        { signal: ctx.signal },
      ))
    } catch {
      // boundary: older hosts may not expose plugin RPC event subscriptions
    }

    void loadQuota()
    void loadMetrics()
    void loadPolicy()
    void loadModelLimits()
    onCleanup(() => {
      clearInterval(timer)
      for (const stop of stopEvents) stop()
      if (typeof document !== "undefined") document.documentElement.removeAttribute("data-ocd-side-panel")
    })
  },
})
