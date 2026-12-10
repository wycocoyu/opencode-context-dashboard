import { createMemo, createSignal, For, Show } from "solid-js"
import { usePlugin, type ComposerPillView, type SessionRef } from "@opencode/plugin/gui"
import type { ContextUsageBucket, ContextUsageInfo } from "./api-types.js"
import type { DashboardState, Translate } from "./state.js"
import {
  compactNumber,
  dateTime,
  milliseconds,
  modelLabel,
  money,
  percent,
  ratioPercent,
  timeOfDay,
  tokensPerSecond,
  wholeNumber,
} from "./format.js"
import { ContextPolicyCard, contextPolicyLabel } from "./policy.js"
import { QuotaPanel } from "./quota.js"
import {
  METRICS_CATEGORY_LABEL,
  cacheHitRate as tokenCacheHitRate,
  familySessionIDs,
  generatedTokens,
  latestRequestForSessions,
  totalTokens,
  type MetricsCategory,
  type MetricsSnapshot,
  type RequestMetric,
  type SessionMetrics,
  type TokenTotals,
} from "../src/shared/metrics.js"

interface FamilySelection {
  readonly ids: readonly string[]
  readonly sessions: readonly SessionMetrics[]
  readonly requests: readonly RequestMetric[]
  readonly latest?: RequestMetric
  readonly running: number
  readonly steps: number
  readonly cost: number
  readonly tokens: TokenTotals
  readonly compactions: number
}

function emptyTotals(): TokenTotals {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
}

function addTotals(left: TokenTotals, right: TokenTotals): TokenTotals {
  return {
    input: left.input + right.input,
    output: left.output + right.output,
    reasoning: left.reasoning + right.reasoning,
    cacheRead: left.cacheRead + right.cacheRead,
    cacheWrite: left.cacheWrite + right.cacheWrite,
  }
}

export function selectFamily(snapshot: MetricsSnapshot | undefined, rootSessionID: string | undefined): FamilySelection {
  if (!snapshot || !rootSessionID) {
    return { ids: [], sessions: [], requests: [], running: 0, steps: 0, cost: 0, tokens: emptyTotals(), compactions: 0 }
  }
  const ids = familySessionIDs(snapshot, rootSessionID)
  const wanted = new Set(ids)
  const sessions = snapshot.sessions.filter((session) => wanted.has(session.sessionID) && session.status !== "deleted")
  const requests = snapshot.requests.filter((request) => wanted.has(request.sessionID))
  const tokens = sessions.reduce((sum, session) => addTotals(sum, session.totals), emptyTotals())
  return {
    ids,
    sessions,
    requests,
    latest: latestRequestForSessions(snapshot.requests, ids),
    running: sessions.filter((session) => session.status === "running").length,
    steps: sessions.reduce((sum, session) => sum + session.steps, 0),
    cost: sessions.reduce((sum, session) => sum + session.cost, 0),
    tokens,
    compactions: sessions.reduce((sum, session) => sum + session.compactionCount, 0),
  }
}


function speedSample(family: FamilySelection): RequestMetric | undefined {
  const latest = family.latest
  if (latest && (latest.decodeTps !== undefined || latest.endToEndTps !== undefined)) return latest
  return family.requests.find((request) => request.decodeTps !== undefined || request.endToEndTps !== undefined)
}


function median(values: readonly number[]): number | undefined {
  if (values.length === 0) return undefined
  const ordered = [...values].sort((left, right) => left - right)
  const middle = Math.floor(ordered.length / 2)
  return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2
}

function rateSummary(requests: readonly RequestMetric[]): {
  readonly sessionDecodeTps?: number
  readonly peakDecodeTps?: number
  readonly ttftP50Ms?: number
} {
  let decodeTokens = 0
  let decodeSeconds = 0
  let peakDecodeTps: number | undefined
  const ttfts: number[] = []
  for (const request of requests) {
    if (request.ttftMs !== undefined) ttfts.push(request.ttftMs)
    if (request.decodeTps !== undefined) {
      const generated = generatedTokens(request.tokens)
      decodeTokens += generated
      decodeSeconds += generated / request.decodeTps
      peakDecodeTps = Math.max(peakDecodeTps ?? 0, request.decodeTps)
    }
  }
  return {
    ...(decodeSeconds > 0 ? { sessionDecodeTps: decodeTokens / decodeSeconds } : {}),
    ...(peakDecodeTps !== undefined ? { peakDecodeTps } : {}),
    ...(ttfts.length > 0 ? { ttftP50Ms: median(ttfts) } : {}),
  }
}

function currentSessionID(session: SessionRef | undefined): string | undefined {
  return session?.id || undefined
}

function exactContextPercent(usage: ContextUsageInfo | undefined): number | undefined {
  if (!usage || usage.window.limit <= 0) return undefined
  return (usage.window.measured / usage.window.limit) * 100
}


function contextWindowLabel(state: DashboardState, usage: ContextUsageInfo): string {
  const measured = wholeNumber(usage.window.measured)
  const limit = wholeNumber(usage.window.limit)
  const total = state.modelLimit(usage.window.model)?.context
  if (total !== undefined) return state.t("dash.inputOfTotal", { measured, limit, context: wholeNumber(total) })
  return state.t("dash.measuredInput", { measured, limit })
}

function contextTone(value: number | undefined): "success" | "warning" | "danger" {
  if (value === undefined) return "success"
  if (value >= 85) return "danger"
  if (value >= 65) return "warning"
  return "success"
}

export function contextPillView(
  metrics: MetricsSnapshot | undefined,
  usage: ContextUsageInfo | undefined,
  sessionID: string | undefined,
  t: Translate,
  compact = false,
): ComposerPillView {
  const exact = exactContextPercent(usage)
  if (exact !== undefined) {
    return {
      label: compact ? percent(exact) : `CTX ${percent(exact)}`,
      icon: "brain",
      tone: contextTone(exact),
      title: t("pill.context.title", { measured: wholeNumber(usage?.window.measured), limit: wholeNumber(usage?.window.limit) }),
    }
  }
  const session = metrics?.sessions.find((row) => row.sessionID === sessionID)
  const estimate = session?.lastContext
  if (estimate) {
    return {
      label: compact ? `~${compactNumber(estimate.total)}` : `EST ${compactNumber(estimate.total)}`,
      icon: "brain",
      tone: "warning",
      title: t("pill.context.estimated", { total: wholeNumber(estimate.total) }),
    }
  }
  return { label: "CTX —", icon: "brain", title: t("pill.context.none") }
}

export function speedPillView(
  metrics: MetricsSnapshot | undefined,
  sessionID: string | undefined,
  t: Translate,
  compact = false,
): ComposerPillView {
  const family = selectFamily(metrics, sessionID)
  const latest = family.latest
  const timed = speedSample(family)
  if (!latest || !timed) return { label: "OUT —", icon: "bolt", title: t("pill.speed.none") }
  const value = timed.decodeTps ?? timed.endToEndTps
  return {
    label: value === undefined ? (compact ? "—/s" : "OUT —") : compact ? `${Math.round(value)}/s` : `OUT ${Math.round(value)}/s`,
    icon: "bolt",
    tone: latest.finish === "error" ? "danger" : undefined,
    title: t("pill.speed.title", { speed: tokensPerSecond(value), duration: milliseconds(timed.durationMs) }),
  }
}

export function cachePillView(
  usage: ContextUsageInfo | undefined,
  metrics: MetricsSnapshot | undefined,
  sessionID: string | undefined,
  t: Translate,
  compact = false,
): ComposerPillView {
  const exactDenominator = usage ? usage.cache.last.input + usage.cache.last.cacheRead + usage.cache.last.cacheWrite : 0
  if (usage && exactDenominator > 0) {
    const rate = usage.cache.last.cacheRead / exactDenominator
    return {
      label: compact ? ratioPercent(rate) : `HIT ${ratioPercent(rate)}`,
      icon: "status",
      tone: rate >= 0.9 ? "success" : rate >= 0.65 ? "warning" : "danger",
      title: t("pill.cache.title", { rate: ratioPercent(rate) }),
    }
  }
  const latest = selectFamily(metrics, sessionID).latest
  return {
    label: compact && latest?.cacheHitRate !== undefined ? ratioPercent(latest.cacheHitRate) : `HIT ${ratioPercent(latest?.cacheHitRate)}`,
    icon: "status",
    tone: latest?.cacheHitRate === undefined ? undefined : latest.cacheHitRate >= 0.9 ? "success" : latest.cacheHitRate >= 0.65 ? "warning" : "danger",
    title: latest?.cacheHitRate === undefined ? t("pill.cache.none") : t("pill.cache.simpleTitle", { rate: ratioPercent(latest.cacheHitRate) }),
  }
}

function MetaRow(props: { readonly label: string; readonly value: unknown }) {
  return (
    <div class="ocd-meta-row">
      <span class="ocd-meta-label">{props.label}</span>
      <span class="ocd-meta-value">{props.value as string}</span>
    </div>
  )
}

function StatCard(props: { readonly label: string; readonly value: unknown; readonly detail?: string }) {
  return (
    <div class="ocd-stat-card">
      <span class="ocd-stat-label">{props.label}</span>
      <strong>{props.value as string}</strong>
      <Show when={props.detail}><span class="ocd-stat-detail">{props.detail}</span></Show>
    </div>
  )
}

function Meter(props: { readonly percent: number | undefined; readonly tone?: string }) {
  return (
    <div class="ocd-meter" aria-hidden="true">
      <div class={`ocd-meter-fill ${props.tone ?? "success"}`} style={{ width: percent(props.percent) }} />
    </div>
  )
}

const BUCKET_COLORS: Record<string, string> = {
  compaction: "#a78bfa",
  files: "#64a8ff",
  skills: "#69c793",
  codemode: "#55c8d8",
  cm_catalog: "#8b9cf5",
  reasoning: "#f472b6",
  mcp: "#e8b45f",
  baseline: "#9aa4b2",
  shell: "#d7c268",
  agents_global: "#61c9a8",
  agents_local: "#61c9a8",
  system: "#9aa4b2",
  tools: "#8b9cf5",
  user: "#64a8ff",
  injected: "#a78bfa",
  assistant: "#55c8d8",
  toolCalls: "#e8b45f",
  toolResults: "#d7c268",
}

function bucketColor(id: string, index: number): string {
  return BUCKET_COLORS[id] ?? ["#64a8ff", "#69c793", "#e8b45f", "#f472b6", "#55c8d8", "#a78bfa"][index % 6]
}

function bucketLabel(id: string, t: Translate): string {
  const key = `bucket.${id}`
  const translated = t(key)
  if (translated !== key) return translated
  const categoryKey = `category.${id}`
  const category = t(categoryKey)
  return category === categoryKey ? id.replaceAll("_", " ") : category
}

function localizedModelLabel(model: Parameters<typeof modelLabel>[0], t: Translate): string {
  return model ? modelLabel(model) : t("dash.unknownModel")
}

function sessionStatusLabel(status: SessionMetrics["status"] | undefined, t: Translate): string {
  const key = `dash.sessionStatus.${status ?? "idle"}`
  const translated = t(key)
  return translated === key ? status ?? t("dash.sessionStatus.idle") : translated
}

function CompositionBar(props: {
  readonly rows: readonly { readonly id: string; readonly label: string; readonly tokens: number }[]
  readonly total: number
}) {
  return (
    <div class="ocd-composition" aria-hidden="true">
      <For each={props.rows}>
        {(row, index) => (
          <div
            class="ocd-composition-segment"
            title={`${row.label}: ${wholeNumber(row.tokens)} tokens`}
            style={{ width: `${Math.max(1.5, (row.tokens / Math.max(1, props.total)) * 100)}%`, background: bucketColor(row.id, index()) }}
          />
        )}
      </For>
    </div>
  )
}

function ExactComposition(props: { readonly state: DashboardState; readonly usage: ContextUsageInfo }) {
  const rows = createMemo(() => props.usage.buckets.filter((bucket) => bucket.tokens > 0).slice(0, 10))
  const usagePercent = createMemo(() => exactContextPercent(props.usage))
  const systemTokens = createMemo(() => props.usage.prompt.system.reduce((sum, part) => sum + part.tokens, 0))
  const toolTokens = createMemo(() => props.usage.prompt.tools.reduce((sum, part) => sum + part.tokens, 0))
  return (
    <section class="ocd-section">
      <div class="ocd-section-head">
        <h3 class="ocd-section-title">{props.state.t("dash.contextWindow")}</h3>
        <span class="ocd-section-value">{percent(usagePercent())}</span>
      </div>
      <div class="ocd-context-total">
        <strong>{wholeNumber(props.usage.window.measured)}</strong>
        <span>{contextWindowLabel(props.state, props.usage)}</span>
      </div>
      <Meter percent={usagePercent()} tone={contextTone(usagePercent())} />
      <CompositionBar rows={rows().map((bucket) => ({ id: bucket.id, label: bucketLabel(bucket.id, props.state.t), tokens: bucket.tokens }))} total={props.usage.window.measured} />
      <div class="ocd-bucket-list">
        <For each={rows()}>
          {(bucket, index) => <BucketRow state={props.state} bucket={bucket} total={props.usage.window.measured} color={bucketColor(bucket.id, index())} />}
        </For>
      </div>
      <div class="ocd-grid-two">
        <MetaRow label={props.state.t("dash.systemPrompt")} value={`${wholeNumber(systemTokens())} tok`} />
        <MetaRow label={props.state.t("dash.toolSchemas")} value={`${wholeNumber(toolTokens())} tok`} />
        <MetaRow label={props.state.t("dash.reserve")} value={`${wholeNumber(props.usage.window.reserve)} tok`} />
        <MetaRow label={props.state.t("dash.compactionTrigger")} value={`${wholeNumber(props.usage.window.compactionTrigger)} tok`} />
      </div>
    </section>
  )
}

function BucketRow(props: { readonly state: DashboardState; readonly bucket: ContextUsageBucket; readonly total: number; readonly color: string }) {
  const top = createMemo(() => props.bucket.items.slice(0, 2).map((item) => item.label).join(" · "))
  return (
    <div class="ocd-bucket-row">
      <div class="ocd-bucket-head">
        <span class="ocd-bucket-name"><i style={{ background: props.color }} />{bucketLabel(props.bucket.id, props.state.t)}</span>
        <strong>{wholeNumber(props.bucket.tokens)}</strong>
        <span class="ocd-bucket-share">{percent((props.bucket.tokens / Math.max(1, props.total)) * 100)}</span>
      </div>
      <Show when={top()}>
        <div class="ocd-bucket-items">{top()}</div>
      </Show>
    </div>
  )
}

function EstimateComposition(props: { readonly state: DashboardState; readonly session: SessionMetrics | undefined }) {
  const estimate = createMemo(() => props.session?.lastContext)
  const rows = createMemo(() => {
    const value = estimate()
    if (!value) return []
    return Object.entries(value.byCategory)
      .filter(([, tokens]) => tokens > 0)
      .map(([id, tokens]) => ({ id, label: bucketLabel(id, props.state.t), tokens }))
      .sort((left, right) => right.tokens - left.tokens)
  })
  return (
    <Show when={estimate()}>
      {(value) => (
        <section class="ocd-section">
          <div class="ocd-section-head">
            <h3 class="ocd-section-title">{props.state.t("dash.liveEstimate")}</h3>
            <span class="ocd-section-value">{compactNumber(value().total)} tok</span>
          </div>
          <p class="ocd-status-detail">{props.state.t("dash.liveEstimateDetail")}</p>
          <CompositionBar rows={rows()} total={value().total} />
          <div class="ocd-bucket-list">
            <For each={rows().slice(0, 8)}>
              {(row) => (
                <div class="ocd-bucket-row">
                  <div class="ocd-bucket-head">
                    <span class="ocd-bucket-name"><i style={{ background: bucketColor(row.id, 0) }} />{row.label}</span>
                    <strong>{wholeNumber(row.tokens)}</strong>
                    <span class="ocd-bucket-share">{percent((row.tokens / Math.max(1, value().total)) * 100)}</span>
                  </div>
                </div>
              )}
            </For>
          </div>
        </section>
      )}
    </Show>
  )
}

function ThroughputCard(props: { readonly state: DashboardState; readonly latest: RequestMetric | undefined; readonly family?: FamilySelection }) {
  const summary = createMemo(() => rateSummary(props.family?.requests ?? (props.latest ? [props.latest] : [])))
  return (
    <section class="ocd-section">
      <div class="ocd-section-head">
        <h3 class="ocd-section-title">{props.state.t("dash.throughput")}</h3>
        <span class="ocd-section-value">{tokensPerSecond(props.latest?.decodeTps ?? props.latest?.endToEndTps)}</span>
      </div>
      <Show when={props.latest} fallback={<div class="ocd-empty-inline">{props.state.t("dash.noStep")}</div>}>
        {(latest) => (
          <div class="ocd-grid-two">
            <MetaRow label={props.state.t("dash.input")} value={`${wholeNumber(latest().tokens.input)} tok`} />
            <MetaRow label={props.state.t("dash.output")} value={`${wholeNumber(latest().tokens.output)} tok`} />
            <MetaRow label={props.state.t("dash.reasoning")} value={`${wholeNumber(latest().tokens.reasoning)} tok`} />
            <MetaRow label={props.state.t("dash.generated")} value={`${wholeNumber(generatedTokens(latest().tokens))} tok`} />
            <MetaRow label={props.state.t("dash.endToEnd")} value={milliseconds(latest().durationMs)} />
            <MetaRow label={props.state.t("dash.ttft")} value={milliseconds(latest().ttftMs)} />
            <MetaRow label={props.state.t("dash.inputSpeed")} value={tokensPerSecond(latest().inputTps)} />
            <MetaRow label={props.state.t("dash.decode")} value={tokensPerSecond(latest().decodeTps)} />
            <MetaRow label={props.state.t("dash.sessionDecode")} value={tokensPerSecond(summary().sessionDecodeTps)} />
            <MetaRow label={props.state.t("dash.peakDecode")} value={tokensPerSecond(summary().peakDecodeTps)} />
            <MetaRow label={props.state.t("dash.ttftP50")} value={milliseconds(summary().ttftP50Ms)} />
            <MetaRow label={props.state.t("dash.e2eSpeed")} value={tokensPerSecond(latest().endToEndTps)} />
            <MetaRow label={props.state.t("dash.finish")} value={latest().finish} />
            <MetaRow label={props.state.t("dash.model")} value={localizedModelLabel(latest().model, props.state.t)} />
          </div>
        )}
      </Show>
    </section>
  )
}

function CacheCard(props: {
  readonly state: DashboardState
  readonly usage: ContextUsageInfo | undefined
  readonly latest: RequestMetric | undefined
  readonly totals: TokenTotals
}) {
  const exactRate = createMemo(() => {
    if (!props.usage) return undefined
    const denominator = props.usage.cache.last.input + props.usage.cache.last.cacheRead + props.usage.cache.last.cacheWrite
    return denominator > 0 ? props.usage.cache.last.cacheRead / denominator : undefined
  })
  const sessionRate = createMemo(() => tokenCacheHitRate(props.totals))
  return (
    <section class="ocd-section">
      <div class="ocd-section-head">
        <h3 class="ocd-section-title">{props.state.t("dash.cache")}</h3>
        <span class="ocd-section-value">{ratioPercent(exactRate() ?? props.latest?.cacheHitRate ?? sessionRate())}</span>
      </div>
      <div class="ocd-grid-two">
        <MetaRow label={props.state.t("dash.lastUncachedInput")} value={`${wholeNumber(props.usage?.cache.last.input ?? props.latest?.tokens.input)} tok`} />
        <MetaRow label={props.state.t("dash.lastCacheRead")} value={`${wholeNumber(props.usage?.cache.last.cacheRead ?? props.latest?.tokens.cacheRead)} tok`} />
        <MetaRow label={props.state.t("dash.lastCacheWrite")} value={`${wholeNumber(props.usage?.cache.last.cacheWrite ?? props.latest?.tokens.cacheWrite)} tok`} />
        <MetaRow label={props.state.t("dash.sessionHitRate")} value={ratioPercent(sessionRate())} />
        <MetaRow label={props.state.t("dash.sessionCacheRead")} value={`${compactNumber(props.totals.cacheRead)} tok`} />
        <MetaRow label={props.state.t("dash.sessionCacheWrite")} value={`${compactNumber(props.totals.cacheWrite)} tok`} />
      </div>
    </section>
  )
}

function CompactionCard(props: {
  readonly state: DashboardState
  readonly snapshot: MetricsSnapshot | undefined
  readonly family: FamilySelection
  readonly usage: ContextUsageInfo | undefined
}) {
  const rows = createMemo(() => {
    const wanted = new Set(props.family.ids)
    return (props.snapshot?.compactions ?? []).filter((row) => wanted.has(row.sessionID)).slice(0, 5)
  })
  return (
    <section class="ocd-section">
      <div class="ocd-section-head">
        <h3 class="ocd-section-title">{props.state.t("dash.compaction")}</h3>
        <span class="ocd-section-value">{props.usage?.compactionCount ?? props.family.compactions}</span>
      </div>
      <Show when={rows().length > 0} fallback={<div class="ocd-empty-inline">{props.state.t("dash.noCompaction")}</div>}>
        <div class="ocd-request-list">
          <For each={rows()}>
            {(row) => (
              <div class="ocd-request-row">
                <div>
                  <strong>{props.state.t(`dash.compaction.${row.reason}`)} · {props.state.t(`dash.compaction.${row.status}`)}</strong>
                  <span>{timeOfDay(row.endedAt)}</span>
                </div>
                <div>
                  <span>{milliseconds(row.durationMs)}</span>
                  <span>{row.preContextTotal ? props.state.t("dash.before", { size: compactNumber(row.preContextTotal) }) : props.state.t("dash.sizeUnknown")}</span>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}

function SessionView(props: { readonly state: DashboardState; readonly session: SessionRef }) {
  const ctx = usePlugin()
  const session = createMemo(() => props.session)
  const sessionID = createMemo(() => currentSessionID(session()))
  const usage = createMemo(() => props.state.contextUsage(session()?.key))
  const family = createMemo(() => selectFamily(props.state.metrics(), sessionID()))
  const current = createMemo(() => props.state.metrics()?.sessions.find((row) => row.sessionID === sessionID()))
  const info = createMemo(() => {
    const currentSession = session()
    return currentSession?.id ? currentSession.server.data.session.get(currentSession.id) : undefined
  })
  const exactPercent = createMemo(() => exactContextPercent(usage()))
  return (
    <div class="ocd-view">
      <div class="ocd-dashboard-heading">
        <div>
          <h2>{info()?.title ?? props.state.t("dash.currentSession")}</h2>
          <p>{localizedModelLabel(usage()?.window.model ?? current()?.model, props.state.t)} · {sessionStatusLabel(current()?.status, props.state.t)}</p>
        </div>
        <ctx.ui.IconButton icon="refresh" label={props.state.t("dash.refreshContext")} size="small" busy={props.state.contextLoading(session()?.key)} onClick={() => props.state.refreshContext()} />
      </div>

      <div class="ocd-stat-grid">
        <StatCard label={props.state.t("dash.context")} value={percent(exactPercent())} detail={`${compactNumber(usage()?.window.measured)} / ${compactNumber(usage()?.window.limit)}`} />
        <StatCard label={props.state.t("dash.outputSpeed")} value={tokensPerSecond(speedSample(family())?.decodeTps ?? speedSample(family())?.endToEndTps)} detail={milliseconds(speedSample(family())?.durationMs)} />
        <StatCard label={props.state.t("dash.cacheHit")} value={ratioPercent(family().latest?.cacheHitRate ?? tokenCacheHitRate(family().tokens))} detail={props.state.t("dash.cacheReadValue", { size: compactNumber(family().tokens.cacheRead) })} />
        <StatCard label={props.state.t("dash.familyCost")} value={money(family().cost)} detail={props.state.t("dash.observedStepsValue", { count: family().steps })} />
      </div>

      <Show when={usage()} fallback={<EstimateComposition state={props.state} session={current()} />}>
        {(value) => <ExactComposition state={props.state} usage={value()} />}
      </Show>
      <ContextPolicyCard state={props.state} />
      <ThroughputCard state={props.state} latest={family().latest} family={family()} />
      <CacheCard state={props.state} usage={usage()} latest={family().latest} totals={family().tokens} />
      <CompactionCard state={props.state} snapshot={props.state.metrics()} family={family()} usage={usage()} />

      <section class="ocd-section">
        <div class="ocd-section-head">
          <h3 class="ocd-section-title">{props.state.t("dash.sessionFamily")}</h3>
          <span class="ocd-section-value">{family().sessions.length}</span>
        </div>
        <div class="ocd-grid-two">
          <MetaRow label={props.state.t("dash.mainSubagents")} value={family().sessions.length} />
          <MetaRow label={props.state.t("dash.running")} value={family().running} />
          <MetaRow label={props.state.t("dash.tokenScope")} value={props.state.t("dash.openCodeLifetime")} />
          <MetaRow label={props.state.t("dash.input")} value={`${compactNumber(family().tokens.input)} tok`} />
          <MetaRow label={props.state.t("dash.output")} value={`${compactNumber(family().tokens.output)} tok`} />
          <MetaRow label={props.state.t("dash.reasoning")} value={`${compactNumber(family().tokens.reasoning)} tok`} />
          <MetaRow label={props.state.t("dash.totalTokens")} value={`${compactNumber(totalTokens(family().tokens))} tok`} />
        </div>
        <div class="ocd-request-list">
          <For each={family().sessions.slice(0, 8)}>
            {(row) => (
              <div class="ocd-request-row">
                <div>
                  <strong>{row.parentID ? props.state.t("dash.subagent") : props.state.t("dash.main")} · {row.agent ?? props.state.t("dash.agentUnknown")}</strong>
                  <span>{row.sessionID.slice(0, 16)}</span>
                </div>
                <div>
                  <span>{compactNumber(totalTokens(row.totals))} tok</span>
                  <span>{sessionStatusLabel(row.status, props.state.t)}</span>
                </div>
              </div>
            )}
          </For>
        </div>
      </section>
    </div>
  )
}


function SessionsView(props: { readonly state: DashboardState; readonly session: SessionRef }) {
  const ctx = usePlugin()
  const current = createMemo(() => props.session)
  const rows = createMemo(() => (props.state.metrics()?.sessions ?? []).filter((row) => row.status !== "deleted").slice(0, 80))
  const titleOf = (sessionID: string) => {
    const session = current()
    if (!session) return sessionID.slice(0, 14)
    return session.server.data.session.get(sessionID)?.title ?? sessionID.slice(0, 14)
  }
  const open = (sessionID: string) => {
    const server = current()?.server.id
    if (server) ctx.tabs.open({ server, id: sessionID }, { focus: true })
  }
  return (
    <div class="ocd-view">
      <div class="ocd-section-head">
        <h2 class="ocd-view-title">{props.state.t("dash.sessionsView")}</h2>
        <span class="ocd-section-value">{rows().length}</span>
      </div>
      <Show when={rows().length > 0} fallback={<div class="ocd-empty"><p class="ocd-empty-title">{props.state.t("dash.noSessions")}</p><p class="ocd-status-detail">{props.state.t("dash.noRequestsDetail")}</p></div>}>
        <div class="ocd-request-list ocd-request-list-large">
          <For each={rows()}>
            {(row) => (
              <button class="ocd-request-row ocd-request-row-large ocd-session-button" onClick={() => open(row.sessionID)}>
                <div class="ocd-request-main">
                  <strong>{titleOf(row.sessionID)}</strong>
                  <span>{row.parentID ? props.state.t("dash.subagent") : props.state.t("dash.main")} · {row.agent ?? props.state.t("dash.agentUnknown")} · {localizedModelLabel(row.model, props.state.t)}</span>
                </div>
                <div class="ocd-request-metrics">
                  <span>{props.state.t("dash.stepsValue", { count: row.steps })}</span>
                  <span>{compactNumber(totalTokens(row.totals))} tok</span>
                  <span>{props.state.t("dash.cacheShort")} {ratioPercent(tokenCacheHitRate(row.totals))}</span>
                  <span>{money(row.cost)}</span>
                  <em class={row.status === "failed" ? "danger" : ""}>{sessionStatusLabel(row.status, props.state.t)}</em>
                </div>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

function RequestsView(props: { readonly state: DashboardState; readonly session: SessionRef }) {
  const [scope, setScope] = createSignal<"family" | "all">("family")
  const session = createMemo(() => props.session)
  const family = createMemo(() => selectFamily(props.state.metrics(), currentSessionID(session())))
  const rows = createMemo(() => {
    const all = props.state.metrics()?.requests ?? []
    return (scope() === "family" ? family().requests : all).slice(0, 48)
  })
  const titleOf = (sessionID: string) => {
    const currentSession = session()
    if (!currentSession) return sessionID.slice(0, 14)
    return currentSession.server.data.session.get(sessionID)?.title ?? sessionID.slice(0, 14)
  }
  return (
    <div class="ocd-view">
      <div class="ocd-section-head">
        <h2 class="ocd-view-title">{props.state.t("dash.requests")}</h2>
        <div class="ocd-segmented">
          <button class={scope() === "family" ? "active" : ""} onClick={() => setScope("family")}>{props.state.t("dash.family")}</button>
          <button class={scope() === "all" ? "active" : ""} onClick={() => setScope("all")}>{props.state.t("dash.all")}</button>
        </div>
      </div>
      <Show when={rows().length > 0} fallback={<div class="ocd-empty"><p class="ocd-empty-title">{props.state.t("dash.noRequests")}</p><p class="ocd-status-detail">{props.state.t("dash.noRequestsDetail")}</p></div>}>
        <div class="ocd-request-list ocd-request-list-large">
          <For each={rows()}>
            {(row) => (
              <div class="ocd-request-row ocd-request-row-large">
                <div class="ocd-request-main">
                  <strong>{titleOf(row.sessionID)}</strong>
                  <span>{timeOfDay(row.endedAt)} · {row.agent ?? props.state.t("dash.agentUnknown")} · {localizedModelLabel(row.model, props.state.t)}</span>
                </div>
                <div class="ocd-request-metrics">
                  <span>{props.state.t("dash.inShort")} {compactNumber(row.tokens.input)}</span>
                  <span>{props.state.t("dash.outShort")} {compactNumber(row.tokens.output)}</span>
                  <span>{props.state.t("dash.cacheShort")} {ratioPercent(row.cacheHitRate)}</span>
                  <span>{tokensPerSecond(row.decodeTps ?? row.endToEndTps)}</span>
                  <span>{milliseconds(row.durationMs)}</span>
                  <em class={row.finish === "error" ? "danger" : ""}>{row.finish}</em>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

function ModelsView(props: { readonly state: DashboardState }) {
  const rows = createMemo(() => props.state.metrics()?.models ?? [])
  const statsRows = createMemo(() => props.state.stats()?.models.slice(0, 8) ?? [])
  return (
    <div class="ocd-view">
      <div class="ocd-section-head">
        <h2 class="ocd-view-title">{props.state.t("dash.models")}</h2>
        <button class="ocd-link-button" onClick={() => props.state.refreshStats()}>{props.state.t("dash.refreshStats")}</button>
      </div>
      <section class="ocd-section">
        <h3 class="ocd-section-title">{props.state.t("dash.observedPlugin")}</h3>
        <Show when={rows().length > 0} fallback={<div class="ocd-empty-inline">{props.state.t("dash.noModelSteps")}</div>}>
          <div class="ocd-model-table">
            <For each={rows()}>
              {(row) => (
                <div class="ocd-model-row">
                  <div>
                    <strong>{localizedModelLabel(row.model, props.state.t)}</strong>
                    <span>{props.state.t("dash.stepCostValue", { steps: row.steps, cost: money(row.cost) })}</span>
                  </div>
                  <div class="ocd-grid-two">
                    <MetaRow label={props.state.t("dash.input")} value={compactNumber(row.tokens.input)} />
                    <MetaRow label={props.state.t("dash.output")} value={compactNumber(row.tokens.output)} />
                    <MetaRow label={props.state.t("dash.reasoning")} value={compactNumber(row.tokens.reasoning)} />
                    <MetaRow label={props.state.t("dash.cacheHit")} value={ratioPercent(tokenCacheHitRate(row.tokens))} />
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </section>
      <section class="ocd-section">
        <h3 class="ocd-section-title">{props.state.t("dash.lifetimeStats")}</h3>
        <Show when={statsRows().length > 0} fallback={<div class="ocd-empty-inline">{props.state.t("dash.openInsightsHint")}</div>}>
          <div class="ocd-model-table">
            <For each={statsRows()}>
              {(row) => (
                <div class="ocd-model-row">
                  <div>
                    <strong>{localizedModelLabel(row.model, props.state.t)}</strong>
                    <span>{props.state.t("dash.stepCostValue", { steps: wholeNumber(row.steps), cost: money(row.cost) })}</span>
                  </div>
                  <div class="ocd-grid-two">
                    <MetaRow label={props.state.t("dash.input")} value={compactNumber(row.tokens.input)} />
                    <MetaRow label={props.state.t("dash.output")} value={compactNumber(row.tokens.output)} />
                    <MetaRow label={props.state.t("dash.cacheRead")} value={compactNumber(row.tokens.cache.read)} />
                    <MetaRow label={props.state.t("dash.total")} value={compactNumber(row.tokens.input + row.tokens.output + row.tokens.reasoning + row.tokens.cache.read + row.tokens.cache.write)} />
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>
      </section>
    </div>
  )
}

function InsightsView(props: { readonly state: DashboardState }) {
  const stats = createMemo(() => props.state.stats())
  const activity = createMemo(() => stats()?.activity.slice(-14) ?? [])
  const maxSteps = createMemo(() => Math.max(1, ...activity().map((row) => row.steps)))
  const toolTotals = createMemo(() => {
    const tools = stats()?.tools
    return tools && tools.mode !== "none" ? tools.totals : undefined
  })
  const cacheRate = createMemo(() => {
    const tokens = stats()?.tokens
    if (!tokens) return undefined
    const denominator = tokens.input + tokens.cache.read + tokens.cache.write
    return denominator > 0 ? tokens.cache.read / denominator : undefined
  })
  return (
    <div class="ocd-view">
      <div class="ocd-section-head">
        <h2 class="ocd-view-title">{props.state.t("dash.globalInsights")}</h2>
        <RefreshStatsButton state={props.state} loading={props.state.statsLoading()} refresh={() => props.state.refreshStats()} />
      </div>
      <Show when={props.state.statsError()}>{(message) => <div class="ocd-error">{message()}</div>}</Show>
      <Show when={stats()} fallback={<div class="ocd-empty"><p class="ocd-empty-title">{props.state.t("dash.statsNotLoaded")}</p><p class="ocd-status-detail">{props.state.t("dash.statsNotLoadedDetail")}</p></div>}>
        {(value) => (
          <>
            <div class="ocd-stat-grid">
              <StatCard label={props.state.t("dash.sessions")} value={wholeNumber(value().sessions)} detail={props.state.t("dash.subagentsValue", { count: wholeNumber(value().subagents) })} />
              <StatCard label={props.state.t("dash.prompts")} value={wholeNumber(value().prompts)} detail={props.state.t("dash.stepsValue", { count: wholeNumber(value().steps) })} />
              <StatCard label={props.state.t("dash.cost")} value={money(value().cost)} detail={props.state.t("dash.reportedByOpenCode")} />
              <StatCard label={props.state.t("dash.cacheHit")} value={ratioPercent(cacheRate())} detail={props.state.t("dash.cacheReadValue", { size: compactNumber(value().tokens.cache.read) })} />
            </div>
            <section class="ocd-section">
              <div class="ocd-section-head">
                <h3 class="ocd-section-title">{props.state.t("dash.tokenTotals")}</h3>
                <span class="ocd-section-value">{compactNumber(value().tokens.input + value().tokens.output + value().tokens.reasoning + value().tokens.cache.read + value().tokens.cache.write)}</span>
              </div>
              <div class="ocd-grid-two">
                <MetaRow label={props.state.t("dash.input")} value={`${compactNumber(value().tokens.input)} tok`} />
                <MetaRow label={props.state.t("dash.output")} value={`${compactNumber(value().tokens.output)} tok`} />
                <MetaRow label={props.state.t("dash.reasoning")} value={`${compactNumber(value().tokens.reasoning)} tok`} />
                <MetaRow label={props.state.t("dash.cacheRead")} value={`${compactNumber(value().tokens.cache.read)} tok`} />
                <MetaRow label={props.state.t("dash.cacheWrite")} value={`${compactNumber(value().tokens.cache.write)} tok`} />
                <MetaRow label={props.state.t("dash.activeDays")} value={props.state.t("dash.streakValue", { days: value().activeDays, streak: value().streak })} />
              </div>
            </section>
            <section class="ocd-section">
              <div class="ocd-section-head">
                <h3 class="ocd-section-title">{props.state.t("dash.recentActivity")}</h3>
                <span class="ocd-section-value">{props.state.t("dash.last14Days")}</span>
              </div>
              <div class="ocd-activity">
                <For each={activity()}>
                  {(row) => (
                    <div class="ocd-activity-day" title={props.state.t("dash.activityTitle", { date: row.date, steps: row.steps })}>
                      <i style={{ height: `${Math.max(8, (row.steps / maxSteps()) * 100)}%` }} />
                      <span>{row.date.slice(5)}</span>
                    </div>
                  )}
                </For>
              </div>
            </section>
            <Show when={toolTotals()}>
              {(tools) => (
                <section class="ocd-section">
                  <h3 class="ocd-section-title">{props.state.t("dash.tools")}</h3>
                  <div class="ocd-grid-two">
                    <MetaRow label={props.state.t("dash.calls")} value={wholeNumber(tools().calls)} />
                    <MetaRow label={props.state.t("dash.succeeded")} value={wholeNumber(tools().succeeded)} />
                    <MetaRow label={props.state.t("dash.failed")} value={wholeNumber(tools().failed)} />
                    <MetaRow label={props.state.t("dash.unfinished")} value={wholeNumber(tools().unfinished)} />
                  </div>
                </section>
              )}
            </Show>
          </>
        )}
      </Show>
    </div>
  )
}

function RefreshStatsButton(props: { readonly state: DashboardState; readonly loading: boolean; readonly refresh: () => void }) {
  const ctx = usePlugin()
  return <ctx.ui.IconButton icon="refresh" label={props.state.t("dash.refreshStats")} size="small" busy={props.loading} onClick={props.refresh} />
}

export function ContextPopover(props: {
  readonly state: DashboardState
  readonly close: () => void
  readonly session?: SessionRef
  readonly openDetails: (session: SessionRef | undefined) => void
}) {
  const ctx = usePlugin()
  const sessionID = createMemo(() => currentSessionID(props.session ?? ctx.sessions.current()))
  const usage = createMemo(() => props.state.contextUsage((props.session ?? ctx.sessions.current())?.key))
  const family = createMemo(() => selectFamily(props.state.metrics(), sessionID()))
  const exactPercent = createMemo(() => exactContextPercent(usage()))
  return (
    <div class="ocd-popover">
      <div class="ocd-heading">
        <div class="ocd-heading-copy">
          <h3 class="ocd-title">{props.state.t("dash.contextWindow")}</h3>
          <p class="ocd-plan">{usage() ? contextWindowLabel(props.state, usage()!) : props.state.t("dash.noExactContext")}</p>
        </div>
        <ctx.ui.IconButton icon="refresh" label={props.state.t("dash.refreshContext")} size="small" busy={props.state.contextLoading((props.session ?? ctx.sessions.current())?.key)} onClick={() => props.state.refreshContext()} />
      </div>
      <Meter percent={exactPercent()} tone={contextTone(exactPercent())} />
      <Show when={usage()} fallback={<EstimateComposition state={props.state} session={props.state.metrics()?.sessions.find((row) => row.sessionID === sessionID())} />}>
        {(value) => (
          <div class="ocd-bucket-list">
            <For each={value().buckets.slice(0, 5)}>
              {(bucket, index) => <BucketRow state={props.state} bucket={bucket} total={value().window.measured} color={bucketColor(bucket.id, index())} />}
            </For>
          </div>
        )}
      </Show>
      <div class="ocd-meta-row">
        <span class="ocd-meta-label">{props.state.t("dash.compactionCount")}</span>
        <span class="ocd-meta-value">{usage()?.compactionCount ?? family().compactions}</span>
      </div>
      <div class="ocd-meta-row">
        <span class="ocd-meta-label">{props.state.t("policy.title")}</span>
        <span class="ocd-meta-value">{contextPolicyLabel(props.state.contextPolicy()?.strategy, props.state.t)}</span>
      </div>
      <div class="ocd-actions">
        <ctx.ui.Button size="small" variant="ghost-muted" icon="layout-right" onClick={() => {
          props.close()
          props.state.setView("session")
          props.openDetails(props.session)
        }}>
          {props.state.t("dash.open")}
        </ctx.ui.Button>
      </div>
    </div>
  )
}

export function SpeedPopover(props: {
  readonly state: DashboardState
  readonly close: () => void
  readonly session?: SessionRef
  readonly openDetails: (session: SessionRef | undefined) => void
}) {
  const ctx = usePlugin()
  const sessionID = createMemo(() => currentSessionID(props.session ?? ctx.sessions.current()))
  const family = createMemo(() => selectFamily(props.state.metrics(), sessionID()))
  return (
    <div class="ocd-popover">
      <div class="ocd-heading">
        <div class="ocd-heading-copy">
          <h3 class="ocd-title">{props.state.t("dash.ioTitle")}</h3>
          <p class="ocd-plan">{props.state.t("dash.latestStepFamily")}</p>
        </div>
      </div>
      <ThroughputCard state={props.state} latest={speedSample(family()) ?? family().latest} family={family()} />
      <div class="ocd-actions">
        <ctx.ui.Button size="small" variant="ghost-muted" icon="layout-right" onClick={() => {
          props.close()
          props.state.setView("requests")
          props.openDetails(props.session)
        }}>
          {props.state.t("dash.openRequests")}
        </ctx.ui.Button>
      </div>
    </div>
  )
}

export function CachePopover(props: {
  readonly state: DashboardState
  readonly close: () => void
  readonly session?: SessionRef
  readonly openDetails: (session: SessionRef | undefined) => void
}) {
  const ctx = usePlugin()
  const current = createMemo(() => props.session ?? ctx.sessions.current())
  const sessionID = createMemo(() => currentSessionID(current()))
  const family = createMemo(() => selectFamily(props.state.metrics(), sessionID()))
  const usage = createMemo(() => props.state.contextUsage(current()?.key))
  return (
    <div class="ocd-popover">
      <div class="ocd-heading">
        <div class="ocd-heading-copy">
          <h3 class="ocd-title">{props.state.t("dash.cacheHitRate")}</h3>
          <p class="ocd-plan">{props.state.t("dash.cachePopoverDetail")}</p>
        </div>
      </div>
      <CacheCard state={props.state} usage={usage()} latest={family().latest} totals={family().tokens} />
      <div class="ocd-actions">
        <ctx.ui.Button size="small" variant="ghost-muted" icon="layout-right" onClick={() => {
          props.close()
          props.state.setView("session")
          props.openDetails(props.session)
        }}>
          {props.state.t("dash.open")}
        </ctx.ui.Button>
      </div>
    </div>
  )
}

export function DashboardPanel(props: { readonly state: DashboardState; readonly session: SessionRef }) {
  const views = [
    ["session", "dash.session"],
    ["sessions", "dash.sessionsView"],
    ["requests", "dash.requests"],
    ["models", "dash.models"],
    ["insights", "dash.insights"],
    ["quota", "dash.quota"],
  ] as const
  return (
    <div class="ocd-panel ocd-dashboard-panel">
      <div class="ocd-dashboard-nav" role="tablist" aria-label={props.state.t("dash.views")}>
        <For each={views}>
          {([id, label]) => (
            <button role="tab" aria-selected={props.state.view() === id} class={props.state.view() === id ? "active" : ""} onClick={() => props.state.setView(id)}>
              {props.state.t(label)}
            </button>
          )}
        </For>
      </div>
      <Show when={props.state.metricsFailure()}>{(message) => <div class="ocd-error">{message()}</div>}</Show>
      <Show when={props.state.view() === "session"}><SessionView state={props.state} session={props.session} /></Show>
      <Show when={props.state.view() === "sessions"}><SessionsView state={props.state} session={props.session} /></Show>
      <Show when={props.state.view() === "requests"}><RequestsView state={props.state} session={props.session} /></Show>
      <Show when={props.state.view() === "models"}><ModelsView state={props.state} /></Show>
      <Show when={props.state.view() === "insights"}><InsightsView state={props.state} /></Show>
      <Show when={props.state.view() === "quota"}><QuotaPanel state={props.state} /></Show>
    </div>
  )
}
