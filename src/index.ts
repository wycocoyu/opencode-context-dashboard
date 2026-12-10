import type { Plugin } from "@opencode/plugin"
import { createContextPolicyStore } from "./context-policy-store.js"
import { isContextStrategy, type ContextPolicyModelLike } from "./context-policy.js"
import { resolveOpenAILogin } from "./credentials.js"
import { createMetricsStore } from "./metrics-store.js"
import { createQuotaStore } from "./store.js"
import { DashboardRpc, type DashboardRefreshReason } from "./shared/rpc.js"
import type { ContextPolicySnapshot } from "./context-policy-store.js"
import type { MetricsSnapshot } from "./shared/metrics.js"
import type { QuotaSnapshot } from "./shared/quota.js"

const POLL_INTERVAL_MS = 5 * 60_000

function scopedStorage(storage: Plugin.Context["storage"], prefix: string): Pick<Plugin.Context["storage"], "get" | "set"> {
  return {
    get: (key) => storage.get(`${prefix}:${key}`),
    set: (key, value) => storage.set(`${prefix}:${key}`, value),
  }
}

function cleanLogError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [redacted]").slice(0, 240)
}

const plugin: Plugin.Plugin = {
  id: "opencode-context-dashboard",
  async setup(ctx) {
    let emitQuota: ((snapshot: QuotaSnapshot) => Promise<void>) | undefined
    let emitMetrics: ((snapshot: MetricsSnapshot) => Promise<void>) | undefined
    let emitPolicy: ((snapshot: ContextPolicySnapshot) => Promise<void>) | undefined
    const locationScope = `location:${encodeURIComponent(ctx.location.directory)}:${encodeURIComponent(ctx.location.workspaceID ?? "default")}`
    const localStorage = scopedStorage(ctx.storage, locationScope)
    const store = createQuotaStore({
      storage: ctx.storage,
      resolveLogin: () => resolveOpenAILogin(ctx.integration),
      onSnapshot: async (snapshot) => {
        await emitQuota?.(snapshot)
      },
    })
    const metrics = createMetricsStore({
      storage: localStorage,
      onSnapshot: async (snapshot) => {
        await emitMetrics?.(snapshot)
      },
    })
    const policy = createContextPolicyStore({
      storage: localStorage,
      resolveLogin: () => resolveOpenAILogin(ctx.integration),
      reloadModels: () => ctx.model.reload(),
      listModels: async () => {
        const result = await ctx.model.list()
        // boundary: OpenCode 2.2 returned a bare array while 2.5 returns { data }
        const rows = result as readonly ContextPolicyModelLike[] | { readonly data?: readonly ContextPolicyModelLike[] }
        return Array.isArray(rows) ? rows : (rows as { readonly data?: readonly ContextPolicyModelLike[] }).data ?? []
      },
      onSnapshot: async (snapshot) => {
        await emitPolicy?.(snapshot)
      },
    })

    await policy.load()

    const registration = await ctx.rpc.register(DashboardRpc, {
      snapshot: async () => ({ snapshot: store.snapshot() }),
      metrics: async () => ({ metrics: metrics.snapshot() }),
      contextPolicy: async () => ({ policy: policy.snapshot() }),
      setContextPolicy: async (input) => {
        const strategy = (input as { strategy?: unknown } | undefined)?.strategy
        if (!isContextStrategy(strategy)) throw new Error("Unknown context strategy")
        return { policy: await policy.setStrategy(strategy) }
      },
      refresh: async (input) => {
        const reason = (input as { reason?: DashboardRefreshReason } | undefined)?.reason ?? "manual"
        return { snapshot: await store.refresh(reason) }
      },
    })
    emitQuota = (snapshot) => registration.events.emit("changed", { snapshot })
    emitMetrics = (snapshot) => registration.events.emit("metricsChanged", { metrics: snapshot })
    emitPolicy = (snapshot) => registration.events.emit("contextPolicyChanged", { policy: snapshot })

    const registrations = [
      await ctx.model.transform((editor) => {
        policy.apply(editor)
      }),
      await ctx.session.hook("context", (event) => {
        metrics.captureContext(event, "primary")
      }),
      await ctx.session.hook("compaction", (event) => {
        metrics.captureContext(event, "compaction")
      }),
    ]

    await Promise.all([store.load(), metrics.load()])
    if (policy.snapshot().strategy !== "inherit") {
      await ctx.model.reload()
      await policy.syncEffective()
    }
    void store.refresh("startup").catch((error) => {
      console.warn(`[opencode-context-dashboard] startup quota refresh failed: ${cleanLogError(error)}`)
    })

    const poll = setInterval(() => {
      void store.refresh("poll").catch((error) => {
        console.warn(`[opencode-context-dashboard] poll quota refresh failed: ${cleanLogError(error)}`)
      })
    }, POLL_INTERVAL_MS)

    const events = new AbortController()
    void (async () => {
      for await (const event of ctx.event.subscribe({
        types: [
          "credential.updated",
          "credential.switched",
          "session.created",
          "session.deleted",
          "session.agent.selected",
          "session.model.selected",
          "session.execution.started",
          "session.execution.succeeded",
          "session.execution.failed",
          "session.execution.interrupted",
          "session.idle",
          "session.step.started",
          "session.step.first-token",
          "session.step.streamed",
          "session.step.ended",
          "session.step.failed",
          "session.usage.updated",
          "session.compaction.started",
          "session.compaction.ended",
          "session.compaction.failed",
        ],
        signal: events.signal,
      })) {
        if (event.type === "credential.updated" || event.type === "credential.switched") {
          await store.refresh("credential")
          try {
            await policy.refreshAuth()
            await ctx.model.reload()
            await policy.syncEffective()
          } catch (error) {
            console.warn(`[opencode-context-dashboard] context policy reload failed: ${cleanLogError(error)}`)
          }
          continue
        }
        await metrics.handleEvent(event)
        if (event.type === "session.step.ended") await store.refreshTurn()
      }
    })().catch((error) => {
      if (!events.signal.aborted) {
        console.warn(`[opencode-context-dashboard] event subscription stopped: ${cleanLogError(error)}`)
      }
    })

    return () => {
      clearInterval(poll)
      events.abort()
      for (const item of registrations) void item.dispose?.()
    }
  },
}

export default plugin
