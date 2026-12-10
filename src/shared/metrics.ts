export type MetricsCategory =
  | "system"
  | "tools"
  | "user"
  | "injected"
  | "skills"
  | "assistant"
  | "reasoning"
  | "toolCalls"
  | "toolResults"

export const METRICS_CATEGORY_ORDER: readonly MetricsCategory[] = [
  "system",
  "tools",
  "user",
  "injected",
  "skills",
  "assistant",
  "reasoning",
  "toolCalls",
  "toolResults",
]

export const METRICS_CATEGORY_LABEL: Record<MetricsCategory, string> = {
  system: "System",
  tools: "Tool schemas",
  user: "User",
  injected: "Injected",
  skills: "Skills",
  assistant: "Assistant",
  reasoning: "Reasoning",
  toolCalls: "Tool calls",
  toolResults: "Tool results",
}

export interface MetricsModelRef {
  readonly providerID: string
  readonly id: string
  readonly variant?: string
}

export interface TokenTotals {
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cacheRead: number
  readonly cacheWrite: number
}

export interface ContextEstimateItem {
  readonly category: MetricsCategory
  readonly label: string
  readonly tokens: number
}

export interface ContextEstimate {
  readonly at: number
  readonly kind: "primary" | "compaction"
  readonly agent?: string
  readonly model?: MetricsModelRef
  readonly total: number
  readonly byCategory: Record<MetricsCategory, number>
  readonly topItems: readonly ContextEstimateItem[]
}

export interface RequestMetric {
  readonly id: string
  readonly sessionID: string
  readonly parentID?: string
  readonly assistantMessageID: string
  readonly agent?: string
  readonly model?: MetricsModelRef
  readonly startedAt?: number
  readonly firstTokenAt?: number
  readonly endedAt: number
  readonly durationMs?: number
  readonly ttftMs?: number
  readonly finish: string
  readonly cost: number
  readonly tokens: TokenTotals
  readonly cacheHitRate?: number
  readonly inputTps?: number
  readonly endToEndTps?: number
  readonly decodeTps?: number
}

export interface CompactionMetric {
  readonly id: string
  readonly sessionID: string
  readonly parentID?: string
  readonly reason: "auto" | "manual"
  readonly startedAt?: number
  readonly endedAt: number
  readonly durationMs?: number
  readonly model?: MetricsModelRef
  readonly cost?: number
  readonly tokens?: TokenTotals
  readonly preContextTotal?: number
  readonly status: "completed" | "failed"
}

export interface SessionMetrics {
  readonly sessionID: string
  readonly parentID?: string
  readonly agent?: string
  readonly model?: MetricsModelRef
  readonly createdAt?: number
  readonly updatedAt: number
  readonly status: "running" | "idle" | "failed" | "interrupted" | "deleted"
  readonly steps: number
  readonly cost: number
  readonly totals: TokenTotals
  readonly totalsSource?: "usage" | "events"
  readonly compactionCount: number
  readonly lastRequestAt?: number
  readonly lastContext?: ContextEstimate
  readonly lastPreCompactionContext?: ContextEstimate
}

export interface ModelMetrics {
  readonly key: string
  readonly model: MetricsModelRef
  readonly steps: number
  readonly cost: number
  readonly tokens: TokenTotals
}

export interface MetricsTotals {
  readonly sessions: number
  readonly runningSessions: number
  readonly subagents: number
  readonly steps: number
  readonly compactions: number
  readonly cost: number
  readonly tokens: TokenTotals
  readonly cacheHitRate?: number
}

export interface MetricsSnapshot {
  readonly version: 1
  readonly revision: number
  readonly updatedAt: number
  readonly totals: MetricsTotals
  readonly sessions: readonly SessionMetrics[]
  readonly requests: readonly RequestMetric[]
  readonly compactions: readonly CompactionMetric[]
  readonly models: readonly ModelMetrics[]
}

export function emptyTokenTotals(): TokenTotals {
  return { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 }
}

export function addTokenTotals(left: TokenTotals, right: TokenTotals): TokenTotals {
  return {
    input: left.input + right.input,
    output: left.output + right.output,
    reasoning: left.reasoning + right.reasoning,
    cacheRead: left.cacheRead + right.cacheRead,
    cacheWrite: left.cacheWrite + right.cacheWrite,
  }
}

export function totalTokens(tokens: TokenTotals): number {
  return tokens.input + tokens.output + tokens.reasoning + tokens.cacheRead + tokens.cacheWrite
}

export function generatedTokens(tokens: TokenTotals): number {
  return tokens.output + tokens.reasoning
}

export function cacheHitRate(tokens: TokenTotals): number | undefined {
  const denominator = tokens.input + tokens.cacheRead + tokens.cacheWrite
  if (denominator <= 0) return undefined
  return tokens.cacheRead / denominator
}

export function tokenTotalsFromUsage(value: {
  readonly input?: unknown
  readonly output?: unknown
  readonly reasoning?: unknown
  readonly cache?: unknown
}): TokenTotals {
  const cache = typeof value.cache === "object" && value.cache !== null ? value.cache as { read?: unknown; write?: unknown } : {}
  const number = (input: unknown) => (typeof input === "number" && Number.isFinite(input) ? Math.max(0, input) : 0)
  return {
    input: number(value.input),
    output: number(value.output),
    reasoning: number(value.reasoning),
    cacheRead: number(cache.read),
    cacheWrite: number(cache.write),
  }
}

export function modelKey(model: MetricsModelRef | undefined): string {
  if (!model) return "unknown"
  return `${model.providerID}/${model.id}${model.variant ? `:${model.variant}` : ""}`
}

export function familySessionIDs(snapshot: MetricsSnapshot, rootSessionID: string): readonly string[] {
  const byParent = new Map<string, string[]>()
  for (const session of snapshot.sessions) {
    if (!session.parentID) continue
    const children = byParent.get(session.parentID) ?? []
    children.push(session.sessionID)
    byParent.set(session.parentID, children)
  }
  const found: string[] = []
  const pending = [rootSessionID]
  const seen = new Set<string>()
  while (pending.length > 0 && found.length < 128) {
    const current = pending.shift()
    if (!current || seen.has(current)) continue
    seen.add(current)
    found.push(current)
    pending.push(...(byParent.get(current) ?? []))
  }
  return found
}

export function latestRequestForSessions(
  requests: readonly RequestMetric[],
  sessionIDs: readonly string[],
): RequestMetric | undefined {
  const wanted = new Set(sessionIDs)
  return requests.find((request) => wanted.has(request.sessionID))
}
