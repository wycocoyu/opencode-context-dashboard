import type { Plugin } from "@opencode/plugin"
import { resolveOpenAILogin } from "./credentials.js"
import { createQuotaStore } from "./store.js"
import { DashboardRpc, type DashboardRefreshReason } from "./shared/rpc.js"
import type { QuotaSnapshot } from "./shared/quota.js"

const POLL_INTERVAL_MS = 5 * 60_000

function cleanLogError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [redacted]").slice(0, 240)
}

const plugin: Plugin.Plugin = {
  id: "opencode-context-dashboard",
  async setup(ctx) {
    let emit: ((snapshot: QuotaSnapshot) => Promise<void>) | undefined
    const store = createQuotaStore({
      storage: ctx.storage,
      resolveLogin: () => resolveOpenAILogin(ctx.integration),
      onSnapshot: async (snapshot) => {
        await emit?.(snapshot)
      },
    })

    const registration = await ctx.rpc.register(DashboardRpc, {
      snapshot: async () => ({ snapshot: store.snapshot() }),
      refresh: async (input) => {
        const reason = (input as { reason?: DashboardRefreshReason } | undefined)?.reason ?? "manual"
        return { snapshot: await store.refresh(reason) }
      },
    })
    emit = (snapshot) => registration.events.emit("changed", { snapshot })

    await store.load()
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
        types: ["credential.updated", "credential.switched", "session.step.ended"],
        signal: events.signal,
      })) {
        if (event.type === "credential.updated" || event.type === "credential.switched") {
          await store.refresh("credential")
        } else if (event.type === "session.step.ended") {
          await store.refreshTurn()
        }
      }
    })().catch((error) => {
      if (!events.signal.aborted) {
        console.warn(`[opencode-context-dashboard] event subscription stopped: ${cleanLogError(error)}`)
      }
    })

    return () => {
      clearInterval(poll)
      events.abort()
    }
  },
}

export default plugin
