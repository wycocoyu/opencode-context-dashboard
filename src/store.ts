import type { Plugin } from "@opencode/plugin"
import type { ResolvedOpenAILogin } from "./credentials.js"
import { queryChatGPTUsage, type ChatGPTUsageQueryResult } from "./openai.js"
import {
  isRecord,
  type AuthSnapshot,
  type QuotaSnapshot,
} from "./shared/quota.js"
import type { DashboardRefreshReason } from "./shared/rpc.js"

const STORAGE_KEY = "chatgpt-quota"
const DEFAULT_TURN_MIN_INTERVAL_MS = 45_000

type Storage = Pick<Plugin.Context["storage"], "get" | "set">

export interface QuotaStoreOptions {
  readonly storage?: Storage
  readonly resolveLogin: () => Promise<ResolvedOpenAILogin>
  readonly fetchUsage?: (input: {
    readonly credential: { readonly accessToken: string; readonly accountID?: string }
  }) => Promise<ChatGPTUsageQueryResult>
  readonly onSnapshot?: (snapshot: QuotaSnapshot) => void | Promise<void>
  readonly now?: () => number
  readonly turnMinIntervalMs?: number
}

export interface QuotaStore {
  readonly snapshot: () => QuotaSnapshot
  readonly load: () => Promise<void>
  readonly refresh: (reason: DashboardRefreshReason) => Promise<QuotaSnapshot>
  readonly refreshTurn: () => Promise<QuotaSnapshot>
}

function iso(nowMs: number): string {
  return new Date(nowMs).toISOString()
}

function emptySnapshot(nowMs: number): QuotaSnapshot {
  return {
    version: 1,
    revision: 0,
    updatedAt: iso(nowMs),
    auth: { state: "missing", message: "Quota has not been checked yet" },
  }
}

function validSnapshot(value: unknown): value is QuotaSnapshot {
  return (
    isRecord(value) &&
    value.version === 1 &&
    typeof value.revision === "number" &&
    typeof value.updatedAt === "string" &&
    isRecord(value.auth) &&
    typeof value.auth.state === "string"
  )
}

function publicAuth(login: ResolvedOpenAILogin): AuthSnapshot {
  const state = login.state === "oauth" ? "configured" : login.state
  return {
    state,
    ...(login.integrationID ? { integrationID: login.integrationID } : {}),
    ...(login.label ? { label: cleanResolveError(login.label) } : {}),
    ...(login.methodID ? { methodID: login.methodID } : {}),
    ...(login.expiresAt !== undefined ? { expiresAt: login.expiresAt } : {}),
    ...("message" in login && login.message ? { message: login.message } : {}),
  }
}

function cleanResolveError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[redacted-email]")
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 240)
}

function shouldPreserveUsage(login: ResolvedOpenAILogin): boolean {
  return login.state === "resolve-error" || login.state === "expired"
}

export function createQuotaStore(options: QuotaStoreOptions): QuotaStore {
  const now = options.now ?? (() => Date.now())
  const fetchUsage =
    options.fetchUsage ??
    ((input: { readonly credential: { readonly accessToken: string; readonly accountID?: string } }) =>
      queryChatGPTUsage(input))
  const turnMinIntervalMs = options.turnMinIntervalMs ?? DEFAULT_TURN_MIN_INTERVAL_MS
  let current = emptySnapshot(now())
  let inFlight: Promise<QuotaSnapshot> | undefined
  let lastRefreshStartedAt = 0

  async function persist(snapshot: QuotaSnapshot): Promise<void> {
    if (!options.storage) return
    try {
      await options.storage.set(STORAGE_KEY, snapshot as unknown as Parameters<Storage["set"]>[1])
    } catch (error) {
      console.warn(`[opencode-context-dashboard] failed to persist quota snapshot: ${cleanResolveError(error)}`)
    }
  }

  async function publish(snapshot: QuotaSnapshot): Promise<QuotaSnapshot> {
    current = snapshot
    await persist(snapshot)
    try {
      await options.onSnapshot?.(snapshot)
    } catch (error) {
      console.warn(`[opencode-context-dashboard] quota snapshot listener failed: ${cleanResolveError(error)}`)
    }
    return snapshot
  }

  function nextSnapshot(parts: Omit<QuotaSnapshot, "version" | "revision" | "updatedAt">): QuotaSnapshot {
    return {
      version: 1,
      revision: current.revision + 1,
      updatedAt: iso(now()),
      ...parts,
    }
  }

  async function performRefresh(): Promise<QuotaSnapshot> {
    lastRefreshStartedAt = now()
    let login: ResolvedOpenAILogin
    try {
      login = await options.resolveLogin()
    } catch (error) {
      login = {
        state: "resolve-error",
        message: `OpenCode login resolution failed: ${cleanResolveError(error) || "unknown error"}`,
      }
    }

    const auth = publicAuth(login)
    if (login.state !== "oauth") {
      const preserve = shouldPreserveUsage(login)
      return publish(
        nextSnapshot({
          auth,
          ...(preserve && current.usage ? { usage: current.usage } : {}),
          ...(preserve && current.lastSuccessAt ? { lastSuccessAt: current.lastSuccessAt } : {}),
          ...(login.message ? { error: { message: login.message, at: iso(now()) } } : {}),
        }),
      )
    }

    const result = await fetchUsage({
      credential: {
        accessToken: login.accessToken,
        ...(login.accountID ? { accountID: login.accountID } : {}),
      },
    })
    if (result.ok) {
      return publish(
        nextSnapshot({
          auth,
          usage: result.usage,
          lastSuccessAt: iso(now()),
        }),
      )
    }

    return publish(
      nextSnapshot({
        auth,
        ...(current.usage ? { usage: current.usage } : {}),
        ...(current.lastSuccessAt ? { lastSuccessAt: current.lastSuccessAt } : {}),
        error: {
          message: result.message,
          at: iso(now()),
          ...(result.status !== undefined ? { status: result.status } : {}),
          ...(result.code ? { code: result.code } : {}),
        },
      }),
    )
  }

  function refresh(): Promise<QuotaSnapshot> {
    inFlight ??= performRefresh().finally(() => {
      inFlight = undefined
    })
    return inFlight
  }

  return {
    snapshot: () => current,

    async load() {
      if (!options.storage) return
      try {
        const stored = await options.storage.get(STORAGE_KEY)
        if (validSnapshot(stored)) current = stored
      } catch (error) {
        console.warn(`[opencode-context-dashboard] failed to load quota snapshot: ${cleanResolveError(error)}`)
      }
    },

    refresh,

    async refreshTurn() {
      if (now() - lastRefreshStartedAt < turnMinIntervalMs) return current
      return refresh()
    },
  }
}
