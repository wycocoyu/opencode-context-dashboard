import type { Accessor } from "solid-js"
import type { ContextUsageInfo, ModelLimitInfo, SessionStatsInfo } from "./api-types.js"
import type { ContextPolicySnapshot } from "../src/context-policy-store.js"
import type { ContextStrategy } from "../src/context-policy.js"
import type { MetricsSnapshot } from "../src/shared/metrics.js"
import type { QuotaSnapshot } from "../src/shared/quota.js"

export type DashboardPanelView = "session" | "sessions" | "requests" | "models" | "insights" | "quota"
export type Translate = (key: string, params?: Record<string, string | number | boolean>) => string

export interface DashboardState {
  readonly t: Translate
  readonly quota: Accessor<QuotaSnapshot | undefined>
  readonly quotaFailure: Accessor<string | undefined>
  readonly quotaRefreshing: Accessor<boolean>
  readonly metrics: Accessor<MetricsSnapshot | undefined>
  readonly metricsFailure: Accessor<string | undefined>
  readonly contextPolicy: Accessor<ContextPolicySnapshot | undefined>
  readonly contextPolicyFailure: Accessor<string | undefined>
  readonly contextPolicySaving: Accessor<boolean>
  readonly contextUsage: (sessionKey: string | undefined) => ContextUsageInfo | undefined
  readonly modelLimit: (model: { readonly providerID: string; readonly id: string } | undefined) => ModelLimitInfo | undefined
  readonly contextError: (sessionKey: string | undefined) => string | undefined
  readonly contextLoading: (sessionKey: string | undefined) => boolean
  readonly stats: Accessor<SessionStatsInfo | undefined>
  readonly statsError: Accessor<string | undefined>
  readonly statsLoading: Accessor<boolean>
  readonly view: Accessor<DashboardPanelView>
  readonly setView: (view: DashboardPanelView) => void
  readonly now: Accessor<number>
  readonly refreshQuota: () => Promise<void>
  readonly setContextPolicy: (strategy: ContextStrategy) => Promise<void>
  readonly refreshContext: () => void
  readonly refreshStats: () => void
}
