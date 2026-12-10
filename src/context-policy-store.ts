import type { Plugin } from "@opencode/plugin"
import {
  contextPolicyTarget,
  isContextStrategy,
  type ContextPolicyModelLike,
  type ContextStrategy,
  type ModelLimitLike,
} from "./context-policy.js"
import type { ResolvedOpenAILogin } from "./credentials.js"
import { isRecord } from "./shared/quota.js"

const STORAGE_KEY = "context-policy"
const CHATGPT_METHODS = new Set(["chatgpt-browser", "chatgpt-headless", "chatgpt-token-sharing"])

type Storage = Pick<Plugin.Context["storage"], "get" | "set">

export interface MutableModelEditor {
  readonly list: (providerID?: string) => readonly (ContextPolicyModelLike & { readonly limit: ModelLimitLike })[]
  readonly update: (providerID: string, modelID: string, update: (model: {
    readonly id: string
    readonly limit: {
      context: number
      input?: number
      output: number
    }
  }) => void) => void
  readonly provider: {
    readonly get: (providerID: string) => {
      readonly models: ReadonlyMap<string, { readonly limit: ModelLimitLike }>
    } | undefined
  }
}

export interface ContextPolicyModelSnapshot {
  readonly providerID: string
  readonly id: string
  readonly modelID?: string
  readonly name?: string
  readonly family?: string
  readonly input: number
  readonly context: number
  readonly output: number
  readonly targetInput: number
  readonly targetContext: number
  readonly overridden: boolean
  readonly sourceInput?: number
  readonly sourceContext?: number
}

export interface ContextPolicySnapshot {
  readonly version: 1
  readonly strategy: ContextStrategy
  readonly updatedAt: number
  readonly auth: {
    readonly state: ResolvedOpenAILogin["state"] | "unknown"
    readonly methodID?: string
    readonly chatgpt: boolean
  }
  readonly models: readonly ContextPolicyModelSnapshot[]
}

export interface ContextPolicyStoreOptions {
  readonly storage?: Storage
  readonly resolveLogin: () => Promise<ResolvedOpenAILogin>
  readonly reloadModels: () => Promise<void>
  readonly listModels?: () => Promise<readonly ContextPolicyModelLike[]>
  readonly onSnapshot?: (snapshot: ContextPolicySnapshot) => void | Promise<void>
  readonly now?: () => number
}

export interface ContextPolicyStore {
  readonly snapshot: () => ContextPolicySnapshot
  readonly load: () => Promise<void>
  readonly refreshAuth: () => Promise<void>
  readonly setStrategy: (strategy: ContextStrategy) => Promise<ContextPolicySnapshot>
  readonly syncEffective: () => Promise<void>
  readonly apply: (editor: MutableModelEditor) => void
}

function inputOf(limit: ModelLimitLike): number {
  return limit.input ?? Math.max(1, limit.context - limit.output)
}

export function createContextPolicyStore(options: ContextPolicyStoreOptions): ContextPolicyStore {
  const now = options.now ?? (() => Date.now())
  let strategy: ContextStrategy = "inherit"
  let updatedAt = now()
  let auth: ContextPolicySnapshot["auth"] = { state: "unknown", chatgpt: false }
  let models: ContextPolicyModelSnapshot[] = []

  function snapshot(): ContextPolicySnapshot {
    return {
      version: 1,
      strategy,
      updatedAt,
      auth,
      models: [...models],
    }
  }

  async function persist(): Promise<void> {
    if (!options.storage) return
    try {
      await options.storage.set(STORAGE_KEY, { version: 1, strategy, updatedAt } as unknown as Parameters<Storage["set"]>[1])
    } catch (error) {
      console.warn(`[opencode-context-dashboard] failed to persist context policy: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  async function publish(): Promise<ContextPolicySnapshot> {
    const value = snapshot()
    await persist()
    try {
      await options.onSnapshot?.(value)
    } catch (error) {
      console.warn(`[opencode-context-dashboard] context policy listener failed: ${error instanceof Error ? error.message : String(error)}`)
    }
    return value
  }

  function apply(editor: MutableModelEditor): void {
    if (strategy === "inherit" || !auth.chatgpt) {
      models = []
      return
    }
    const rows: ContextPolicyModelSnapshot[] = []
    for (const model of editor.list("openai")) {
      const source = editor.provider.get("openai")?.models.get(model.id)?.limit
      const target = contextPolicyTarget(model, strategy, source)
      if (!target) continue
      editor.update("openai", model.id, (item) => {
        item.limit.input = target.input
        item.limit.context = target.context
      })
      rows.push({
        providerID: model.providerID,
        id: model.id,
        ...(model.modelID ? { modelID: model.modelID } : {}),
        ...(model.name ? { name: model.name } : {}),
        ...(model.family ? { family: model.family } : {}),
        input: target.input,
        context: target.context,
        output: target.output,
        targetInput: target.input,
        targetContext: target.context,
        overridden: false,
        ...(source ? { sourceInput: inputOf(source), sourceContext: source.context } : {}),
      })
    }
    models = rows
  }

  async function syncEffective(): Promise<void> {
    if (!options.listModels) return
    if (strategy === "inherit" || !auth.chatgpt) {
      models = []
      return
    }
    const targets = new Map(models.map((row) => [row.id, row]))
    const effective: ContextPolicyModelSnapshot[] = []
    for (const model of await options.listModels()) {
      const target = targets.get(model.id)
      if (!target) continue
      const input = inputOf(model.limit)
      const context = model.limit.context
      effective.push({
        ...target,
        input,
        context,
        output: model.limit.output,
        overridden: input !== target.targetInput || context !== target.targetContext,
      })
    }
    models = effective
  }

  async function refreshAuth(): Promise<void> {
    const login = await options.resolveLogin()
    const methodID = login.methodID
    auth = {
      state: login.state,
      ...(methodID ? { methodID } : {}),
      chatgpt: methodID !== undefined && CHATGPT_METHODS.has(methodID),
    }
  }

  return {
    snapshot,
    async load() {
      if (options.storage) {
        const stored = await options.storage.get(STORAGE_KEY).catch(() => undefined)
        if (isRecord(stored) && stored.version === 1 && isContextStrategy(stored.strategy)) {
          strategy = stored.strategy
          if (typeof stored.updatedAt === "number" && Number.isFinite(stored.updatedAt)) updatedAt = stored.updatedAt
        }
      }
      await refreshAuth()
    },
    refreshAuth,
    async setStrategy(next) {
      strategy = next
      updatedAt = now()
      await options.reloadModels()
      await syncEffective()
      return publish()
    },
    syncEffective,
    apply,
  }
}
