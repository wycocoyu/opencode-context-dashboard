export interface ContextUsagePromptPart {
  readonly label: string
  readonly source: string
  readonly chars: number
  readonly tokens: number
}

export interface ContextUsageItemRef {
  readonly kind?: string
  readonly messageID?: string
  readonly partID?: string
  readonly toolName?: string
  readonly source?: string
  readonly name?: string
}

export interface ContextUsageBucketItem {
  readonly id: string
  readonly label: string
  readonly tokens: number
  readonly chars: number
  readonly inTok?: number
  readonly outTok?: number
  readonly ref?: ContextUsageItemRef
}

export interface ContextUsageBucket {
  readonly id: string
  readonly tokens: number
  readonly count: number
  readonly items: readonly ContextUsageBucketItem[]
  readonly inTok?: number
  readonly outTok?: number
}

export interface ContextUsageStep {
  readonly seq: number
  readonly messageID: string
  readonly prompt: number
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cacheRead: number
  readonly cacheWrite: number
  readonly delta: number
  readonly primary?: string
  readonly label?: string
}

export interface ContextUsageInfo {
  readonly sessionID: string
  readonly throughSeq: number
  readonly compacted: boolean
  readonly compactionCount: number
  readonly estimatedTotal: number
  readonly window: {
    readonly measured: number
    readonly limit: number
    readonly compactionTrigger?: number
    readonly reserve?: number
    readonly lastOutput?: number
    readonly lastReasoning?: number
    readonly model?: {
      readonly id: string
      readonly providerID: string
      readonly variant?: string
    }
  }
  readonly cache: {
    readonly last: {
      readonly input: number
      readonly cacheRead: number
      readonly cacheWrite: number
    }
    readonly session: {
      readonly input: number
      readonly cacheRead: number
      readonly cacheWrite: number
    }
    readonly misses: number
  }
  readonly media: {
    readonly count: number
    readonly bytes: number
  }
  readonly prompt: {
    readonly source: string
    readonly system: readonly ContextUsagePromptPart[]
    readonly tools: readonly ContextUsagePromptPart[]
  }
  readonly buckets: readonly ContextUsageBucket[]
  readonly steps: readonly ContextUsageStep[]
}

export interface SessionStatsInfo {
  readonly range: {
    readonly from: number
    readonly to: number
  }
  readonly sessions: number
  readonly subagents: number
  readonly prompts: number
  readonly steps: number
  readonly tokens: {
    readonly input: number
    readonly output: number
    readonly reasoning: number
    readonly cache: {
      readonly read: number
      readonly write: number
    }
  }
  readonly cost: number
  readonly tools:
    | { readonly mode: "none" }
    | {
        readonly mode: "summary" | "detail"
        readonly totals: {
          readonly calls: number
          readonly succeeded: number
          readonly failed: number
          readonly unfinished: number
        }
      }
  readonly activeDays: number
  readonly streak: number
  readonly activity: readonly {
    readonly date: string
    readonly steps: number
  }[]
  readonly models: readonly {
    readonly model: {
      readonly id: string
      readonly providerID: string
      readonly variant?: string
    }
    readonly steps: number
    readonly tokens: SessionStatsInfo["tokens"]
    readonly cost: number
  }[]
}

export interface ModelLimitInfo {
  readonly context: number
  readonly input?: number
  readonly output: number
}

export interface ModelListRow {
  readonly id: string
  readonly providerID: string
  readonly limit: ModelLimitInfo
}
