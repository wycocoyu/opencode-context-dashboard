import type { Plugin } from "@opencode/plugin"
import { estimateContextComposition, type ContextEstimateInput } from "./context-estimate.js"
import {
  addTokenTotals,
  cacheHitRate,
  emptyTokenTotals,
  generatedTokens,
  modelKey,
  tokenTotalsFromUsage,
  totalTokens,
  type CompactionMetric,
  type ContextEstimate,
  type MetricsModelRef,
  type MetricsSnapshot,
  type MetricsTotals,
  type ModelMetrics,
  type RequestMetric,
  type SessionMetrics,
  type TokenTotals,
} from "./shared/metrics.js"
import { isRecord } from "./shared/quota.js"

const STORAGE_KEY = "context-metrics"
const MAX_SESSIONS = 160
const MAX_REQUESTS = 240
const MAX_COMPACTIONS = 120
const MAX_COMPLETED_STEP_KEYS = MAX_REQUESTS * 2

type Storage = Pick<Plugin.Context["storage"], "get" | "set">

type MutableTokenTotals = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

interface SessionState {
  sessionID: string
  parentID?: string
  agent?: string
  model?: MetricsModelRef
  createdAt?: number
  updatedAt: number
  status: SessionMetrics["status"]
  steps: number
  eventCost: number
  usageCost?: number
  eventTotals: MutableTokenTotals
  usageTotals?: TokenTotals
  compactionCount: number
  lastRequestAt?: number
  lastContext?: ContextEstimate
  lastPreCompactionContext?: ContextEstimate
}

interface ActiveStep {
  readonly sessionID: string
  readonly assistantMessageID: string
  readonly startedAt?: number
  readonly startObserved: boolean
  firstTokenAt?: number
  streamedAt?: number
  agent?: string
  model?: MetricsModelRef
}

interface ActiveCompaction {
  readonly sessionID: string
  readonly startedAt: number
  readonly reason: "auto" | "manual"
}

export interface MetricsEvent {
  readonly id?: string
  readonly type: string
  readonly created: number
  readonly data?: unknown
}

export interface MetricsStoreOptions {
  readonly storage?: Storage
  readonly onSnapshot?: (snapshot: MetricsSnapshot) => void | Promise<void>
  readonly now?: () => number
}

export interface MetricsStore {
  readonly snapshot: () => MetricsSnapshot
  readonly load: () => Promise<void>
  readonly captureContext: (input: ContextEstimateInput, kind: "primary" | "compaction") => void
  readonly handleEvent: (event: MetricsEvent) => Promise<void>
}

function cloneTokens(tokens: TokenTotals): MutableTokenTotals {
  return {
    input: tokens.input,
    output: tokens.output,
    reasoning: tokens.reasoning,
    cacheRead: tokens.cacheRead,
    cacheWrite: tokens.cacheWrite,
  }
}

function addInto(target: MutableTokenTotals, tokens: TokenTotals): void {
  target.input += tokens.input
  target.output += tokens.output
  target.reasoning += tokens.reasoning
  target.cacheRead += tokens.cacheRead
  target.cacheWrite += tokens.cacheWrite
}

function immutableTokens(tokens: MutableTokenTotals): TokenTotals {
  return { ...tokens }
}

function modelFrom(value: unknown): MetricsModelRef | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.providerID !== "string" || typeof value.id !== "string") return undefined
  return {
    providerID: value.providerID,
    id: value.id,
    ...(typeof value.variant === "string" ? { variant: value.variant } : {}),
  }
}

function eventData(event: MetricsEvent): Record<string, unknown> {
  return isRecord(event.data) ? event.data : {}
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function emptySnapshot(nowMs: number): MetricsSnapshot {
  return {
    version: 1,
    revision: 0,
    updatedAt: nowMs,
    totals: {
      sessions: 0,
      runningSessions: 0,
      subagents: 0,
      steps: 0,
      compactions: 0,
      cost: 0,
      tokens: emptyTokenTotals(),
    },
    sessions: [],
    requests: [],
    compactions: [],
    models: [],
  }
}

function validSnapshot(value: unknown): value is MetricsSnapshot {
  return (
    isRecord(value) &&
    value.version === 1 &&
    typeof value.revision === "number" &&
    typeof value.updatedAt === "number" &&
    Array.isArray(value.sessions) &&
    Array.isArray(value.requests) &&
    Array.isArray(value.compactions) &&
    Array.isArray(value.models)
  )
}

export function createMetricsStore(options: MetricsStoreOptions): MetricsStore {
  const now = options.now ?? (() => Date.now())
  const sessions = new Map<string, SessionState>()
  const requests: RequestMetric[] = []
  const compactions: CompactionMetric[] = []
  const models = new Map<string, { model?: MetricsModelRef; steps: number; cost: number; tokens: MutableTokenTotals }>()
  const completedSteps = new Set<string>()
  const activeSteps = new Map<string, ActiveStep>()
  const activeCompactions = new Map<string, ActiveCompaction>()
  let current = emptySnapshot(now())

  function sessionState(sessionID: string, at: number): SessionState {
    const existing = sessions.get(sessionID)
    if (existing) return existing
    const created: SessionState = {
      sessionID,
      updatedAt: at,
      status: "idle",
      steps: 0,
      eventCost: 0,
      eventTotals: cloneTokens(emptyTokenTotals()),
      compactionCount: 0,
    }
    sessions.set(sessionID, created)
    return created
  }

  function sessionTokens(session: SessionState): TokenTotals {
    return session.usageTotals ?? immutableTokens(session.eventTotals)
  }

  function sessionCost(session: SessionState): number {
    return session.usageCost ?? session.eventCost
  }

  function buildTotals(): MetricsTotals {
    let tokens = emptyTokenTotals()
    let cost = 0
    let steps = 0
    let runningSessions = 0
    let subagents = 0
    for (const session of sessions.values()) {
      if (session.status === "deleted") continue
      tokens = addTokenTotals(tokens, sessionTokens(session))
      cost += sessionCost(session)
      steps += session.steps
      if (session.status === "running") runningSessions += 1
      if (session.parentID) subagents += 1
    }
    return {
      sessions: Array.from(sessions.values()).filter((session) => session.status !== "deleted").length,
      runningSessions,
      subagents,
      steps,
      compactions: Array.from(sessions.values()).reduce((sum, session) => sum + session.compactionCount, 0),
      cost,
      tokens,
      ...(cacheHitRate(tokens) !== undefined ? { cacheHitRate: cacheHitRate(tokens) } : {}),
    }
  }

  function buildSnapshot(revision: number): MetricsSnapshot {
    const sessionRows: SessionMetrics[] = Array.from(sessions.values())
      .map((session) => ({
        sessionID: session.sessionID,
        ...(session.parentID ? { parentID: session.parentID } : {}),
        ...(session.agent ? { agent: session.agent } : {}),
        ...(session.model ? { model: session.model } : {}),
        ...(session.createdAt !== undefined ? { createdAt: session.createdAt } : {}),
        updatedAt: session.updatedAt,
        status: session.status,
        steps: session.steps,
        cost: sessionCost(session),
        totals: sessionTokens(session),
        totalsSource: session.usageTotals ? ("usage" as const) : ("events" as const),
        compactionCount: session.compactionCount,
        ...(session.lastRequestAt !== undefined ? { lastRequestAt: session.lastRequestAt } : {}),
        ...(session.lastContext ? { lastContext: session.lastContext } : {}),
        ...(session.lastPreCompactionContext ? { lastPreCompactionContext: session.lastPreCompactionContext } : {}),
      }))
      .sort((left, right) => right.updatedAt - left.updatedAt)

    const modelRows: ModelMetrics[] = Array.from(models.entries())
      .map(([key, value]) => ({
        key,
        ...(value.model ? { model: value.model } : { model: { providerID: "unknown", id: "unknown" } }),
        steps: value.steps,
        cost: value.cost,
        tokens: immutableTokens(value.tokens),
      }))
      .sort((left, right) => totalTokens(right.tokens) - totalTokens(left.tokens))

    return {
      version: 1,
      revision,
      updatedAt: now(),
      totals: buildTotals(),
      sessions: sessionRows,
      requests: [...requests],
      compactions: [...compactions],
      models: modelRows,
    }
  }

  async function persist(snapshot: MetricsSnapshot): Promise<void> {
    if (!options.storage) return
    try {
      await options.storage.set(STORAGE_KEY, snapshot as unknown as Parameters<Storage["set"]>[1])
    } catch (error) {
      console.warn(`[opencode-context-dashboard] failed to persist metrics snapshot: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  let publishQueue: Promise<void> = Promise.resolve()

  async function publish(): Promise<void> {
    const task = publishQueue.then(async () => {
      prune()
      current = buildSnapshot(current.revision + 1)
      await persist(current)
      try {
        await options.onSnapshot?.(current)
      } catch (error) {
        console.warn(`[opencode-context-dashboard] metrics snapshot listener failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    })
    publishQueue = task.catch(() => {})
    return task
  }

  function prune(): void {
    if (requests.length > MAX_REQUESTS) requests.length = MAX_REQUESTS
    if (compactions.length > MAX_COMPACTIONS) compactions.length = MAX_COMPACTIONS
    while (completedSteps.size > MAX_COMPLETED_STEP_KEYS) {
      const oldest = completedSteps.values().next().value
      if (oldest === undefined) break
      completedSteps.delete(oldest)
    }
    if (sessions.size <= MAX_SESSIONS) return
    const ordered = Array.from(sessions.values()).sort((left, right) => left.updatedAt - right.updatedAt)
    for (const session of ordered) {
      if (sessions.size <= MAX_SESSIONS) break
      if (session.status === "running") continue
      sessions.delete(session.sessionID)
    }
  }

  function recordModel(step: ActiveStep, tokens: TokenTotals, cost: number): void {
    const key = modelKey(step.model)
    const existing = models.get(key) ?? {
      ...(step.model ? { model: step.model } : {}),
      steps: 0,
      cost: 0,
      tokens: cloneTokens(emptyTokenTotals()),
    }
    existing.steps += 1
    existing.cost += cost
    addInto(existing.tokens, tokens)
    models.set(key, existing)
  }

  function completeStep(event: MetricsEvent, failed: boolean): void {
    const data = eventData(event)
    const sessionID = stringValue(data.sessionID)
    const assistantMessageID = stringValue(data.assistantMessageID)
    if (!sessionID || !assistantMessageID) return

    const stepKey = `${sessionID}:${assistantMessageID}`
    if (completedSteps.has(stepKey)) return
    completedSteps.add(stepKey)

    const active = activeSteps.get(stepKey) ?? {
      sessionID,
      assistantMessageID,
      startObserved: false,
    }
    activeSteps.delete(stepKey)

    const session = sessionState(sessionID, event.created)
    const tokens = tokenTotalsFromUsage(isRecord(data.tokens) ? data.tokens : {})
    const cost = numberValue(data.cost) ?? 0
    const startedAt = active.startedAt
    const durationMs = active.startObserved && startedAt !== undefined ? Math.max(1, event.created - startedAt) : undefined
    const firstTokenAt = active.firstTokenAt
    const generated = generatedTokens(tokens)
    const promptTokens = tokens.input + tokens.cacheRead + tokens.cacheWrite
    const ttftMs = firstTokenAt === undefined || startedAt === undefined || !active.startObserved ? undefined : Math.max(1, firstTokenAt - startedAt)
    const inputTps = promptTokens > 0 && ttftMs !== undefined ? promptTokens / (ttftMs / 1000) : undefined
    const endToEndTps = generated > 0 && durationMs !== undefined ? generated / (durationMs / 1000) : undefined
    const streamedAt = active.streamedAt
    const decodeMs = firstTokenAt === undefined || streamedAt === undefined ? undefined : Math.max(1, streamedAt - firstTokenAt)
    const decodeTps = generated >= 30 && decodeMs !== undefined && decodeMs >= 1000 ? generated / (decodeMs / 1000) : undefined
    const hitRate = cacheHitRate(tokens)
    const finish = failed ? "error" : stringValue(data.finish) ?? "unknown"
    const model = active.model ?? session.model
    const agent = active.agent ?? session.agent

    const request: RequestMetric = {
      id: stepKey,
      sessionID,
      ...(session.parentID ? { parentID: session.parentID } : {}),
      assistantMessageID,
      ...(agent ? { agent } : {}),
      ...(model ? { model } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...(firstTokenAt !== undefined ? { firstTokenAt } : {}),
      endedAt: event.created,
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(ttftMs !== undefined ? { ttftMs } : {}),
      finish,
      cost,
      tokens,
      ...(hitRate !== undefined ? { cacheHitRate: hitRate } : {}),
      ...(inputTps !== undefined ? { inputTps } : {}),
      ...(endToEndTps !== undefined ? { endToEndTps } : {}),
      ...(decodeTps !== undefined ? { decodeTps } : {}),
    }
    requests.unshift(request)
    requests.sort((left, right) => right.endedAt - left.endedAt)

    session.steps += 1
    session.eventCost += cost
    addInto(session.eventTotals, tokens)
    session.updatedAt = event.created
    session.lastRequestAt = event.created
    if (agent) session.agent = agent
    if (model) session.model = model

    recordModel({ ...active, agent, model }, tokens, cost)
  }

  function updateSessionIdentity(data: Record<string, unknown>, at: number): void {
    const sessionID = stringValue(data.sessionID)
    if (!sessionID) return
    const session = sessionState(sessionID, at)
    const parentID = stringValue(data.parentID)
    const agent = stringValue(data.agent)
    const model = modelFrom(data.model)
    if (parentID) session.parentID = parentID
    if (agent) session.agent = agent
    if (model) session.model = model
    if (session.createdAt === undefined) session.createdAt = at
    session.updatedAt = at
  }

  async function handleEvent(event: MetricsEvent): Promise<void> {
    const data = eventData(event)
    const sessionID = stringValue(data.sessionID)
    let publishNeeded = true

    if (event.type === "session.created") {
      updateSessionIdentity(data, event.created)
    } else if (event.type === "session.agent.selected" || event.type === "session.model.selected") {
      updateSessionIdentity(data, event.created)
    } else if (event.type === "session.deleted") {
      if (sessionID) {
        const session = sessionState(sessionID, event.created)
        session.status = "deleted"
        session.updatedAt = event.created
      }
    } else if (event.type === "session.execution.started") {
      if (sessionID) {
        const session = sessionState(sessionID, event.created)
        session.status = "running"
        session.updatedAt = event.created
      }
    } else if (event.type === "session.execution.succeeded" || event.type === "session.idle") {
      if (sessionID) {
        const session = sessionState(sessionID, event.created)
        session.status = "idle"
        session.updatedAt = event.created
      }
    } else if (event.type === "session.execution.failed") {
      if (sessionID) {
        const session = sessionState(sessionID, event.created)
        session.status = "failed"
        session.updatedAt = event.created
      }
    } else if (event.type === "session.execution.interrupted") {
      if (sessionID) {
        const session = sessionState(sessionID, event.created)
        session.status = "interrupted"
        session.updatedAt = event.created
      }
    } else if (event.type === "session.step.started") {
      const assistantMessageID = stringValue(data.assistantMessageID)
      if (sessionID && assistantMessageID) {
        const session = sessionState(sessionID, event.created)
        const agent = stringValue(data.agent) ?? session.agent
        const model = modelFrom(data.model) ?? session.model
        if (agent) session.agent = agent
        if (model) session.model = model
        session.status = "running"
        session.updatedAt = event.created
        activeSteps.set(`${sessionID}:${assistantMessageID}`, {
          sessionID,
          assistantMessageID,
          startedAt: numberValue(data.started) ?? event.created,
          startObserved: true,
          ...(agent ? { agent } : {}),
          ...(model ? { model } : {}),
        })
      }
    } else if (event.type === "session.step.first-token") {
      const assistantMessageID = stringValue(data.assistantMessageID)
      if (sessionID && assistantMessageID) {
        const key = `${sessionID}:${assistantMessageID}`
        let active = activeSteps.get(key)
        if (!active) {
          active = { sessionID, assistantMessageID, startObserved: false }
          activeSteps.set(key, active)
        }
        active.firstTokenAt = event.created
      }
      publishNeeded = false
    } else if (event.type === "session.step.streamed") {
      const assistantMessageID = stringValue(data.assistantMessageID)
      if (sessionID && assistantMessageID) {
        const key = `${sessionID}:${assistantMessageID}`
        let active = activeSteps.get(key)
        if (!active) {
          active = { sessionID, assistantMessageID, startObserved: false }
          activeSteps.set(key, active)
        }
        active.streamedAt = event.created
      }
      publishNeeded = false
    } else if (event.type === "session.step.ended") {
      completeStep(event, false)
    } else if (event.type === "session.step.failed") {
      completeStep(event, true)
    } else if (event.type === "session.usage.updated") {
      if (sessionID) {
        const session = sessionState(sessionID, event.created)
        session.usageTotals = tokenTotalsFromUsage(isRecord(data.tokens) ? data.tokens : {})
        session.usageCost = numberValue(data.cost) ?? 0
        session.updatedAt = event.created
      }
    } else if (event.type === "session.compaction.started") {
      if (sessionID) {
        activeCompactions.set(sessionID, {
          sessionID,
          startedAt: event.created,
          reason: data.reason === "manual" ? "manual" : "auto",
        })
        const session = sessionState(sessionID, event.created)
        session.updatedAt = event.created
      }
    } else if (event.type === "session.compaction.ended" || event.type === "session.compaction.failed") {
      if (sessionID) {
        const active = activeCompactions.get(sessionID)
        activeCompactions.delete(sessionID)
        const session = sessionState(sessionID, event.created)
        const tokens = isRecord(data.tokens) ? tokenTotalsFromUsage(data.tokens) : undefined
        const metric: CompactionMetric = {
          id: `${sessionID}:${event.id ?? event.created}`,
          sessionID,
          ...(session.parentID ? { parentID: session.parentID } : {}),
          reason: active?.reason ?? (data.reason === "manual" ? "manual" : "auto"),
          ...(active?.startedAt !== undefined ? { startedAt: active.startedAt } : {}),
          endedAt: event.created,
          ...(active?.startedAt !== undefined ? { durationMs: Math.max(1, event.created - active.startedAt) } : {}),
          ...(modelFrom(data.model) ? { model: modelFrom(data.model) } : {}),
          ...(numberValue(data.cost) !== undefined ? { cost: numberValue(data.cost) } : {}),
          ...(tokens ? { tokens } : {}),
          ...(session.lastPreCompactionContext ? { preContextTotal: session.lastPreCompactionContext.total } : {}),
          status: event.type === "session.compaction.ended" ? "completed" : "failed",
        }
        compactions.unshift(metric)
        compactions.sort((left, right) => right.endedAt - left.endedAt)
        session.compactionCount += 1
        session.updatedAt = event.created
      }
    } else {
      publishNeeded = false
    }

    if (publishNeeded) await publish()
  }

  return {
    snapshot: () => current,
    async load() {
      if (!options.storage) return
      const stored = await options.storage.get(STORAGE_KEY).catch(() => undefined)
      if (!validSnapshot(stored)) return
      current = stored
      sessions.clear()
      requests.length = 0
      compactions.length = 0
      models.clear()
      completedSteps.clear()
      for (const session of stored.sessions) {
        const totals = session.totals ?? emptyTokenTotals()
        const usageAuthoritative = session.totalsSource !== "events"
        sessions.set(session.sessionID, {
          sessionID: session.sessionID,
          ...(session.parentID ? { parentID: session.parentID } : {}),
          ...(session.agent ? { agent: session.agent } : {}),
          ...(session.model ? { model: session.model } : {}),
          ...(session.createdAt !== undefined ? { createdAt: session.createdAt } : {}),
          updatedAt: session.updatedAt,
          status: session.status,
          steps: session.steps,
          eventCost: usageAuthoritative ? 0 : session.cost,
          ...(usageAuthoritative ? { usageCost: session.cost, usageTotals: totals } : {}),
          eventTotals: usageAuthoritative ? cloneTokens(emptyTokenTotals()) : cloneTokens(totals),
          compactionCount: session.compactionCount,
          ...(session.lastRequestAt !== undefined ? { lastRequestAt: session.lastRequestAt } : {}),
          ...(session.lastContext ? { lastContext: session.lastContext } : {}),
          ...(session.lastPreCompactionContext ? { lastPreCompactionContext: session.lastPreCompactionContext } : {}),
        })
      }
      requests.push(...stored.requests)
      compactions.push(...stored.compactions)
      for (const request of [...stored.requests].reverse()) completedSteps.add(request.id)
      for (const model of stored.models) {
        models.set(model.key, {
          model: model.model,
          steps: model.steps,
          cost: model.cost,
          tokens: cloneTokens(model.tokens),
        })
      }
    },
    captureContext(input, kind) {
      const estimate = estimateContextComposition(input, { at: now(), kind })
      const session = sessionState(input.sessionID, estimate.at)
      if (kind === "compaction") session.lastPreCompactionContext = estimate
      else session.lastContext = estimate
      session.updatedAt = estimate.at
      void publish().catch((error) => {
        console.warn(`[opencode-context-dashboard] metrics publish failed: ${error instanceof Error ? error.message : String(error)}`)
      })
    },
    handleEvent,
  }
}
