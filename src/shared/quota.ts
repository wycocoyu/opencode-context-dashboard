export type QuotaWindowKey = "hourly" | "weekly" | "monthly" | "codeReview"

export interface QuotaWindow {
  readonly key: QuotaWindowKey
  readonly label: string
  readonly percentUsed: number
  readonly percentRemaining: number
  readonly durationSeconds?: number
  readonly startedAt?: string
  readonly resetAt?: string
}

export interface ChatGPTCredits {
  readonly hasCredits: boolean
  readonly unlimited: boolean
  readonly balance?: string
}

export interface ChatGPTModelUsage {
  readonly available?: boolean
  readonly availableAt?: string
  readonly creditsWouldEnable?: boolean
}

export interface ChatGPTUsage {
  readonly planType?: string
  readonly planLabel: string
  readonly windows: readonly QuotaWindow[]
  readonly credits?: ChatGPTCredits
  readonly modelUsage: Readonly<Record<string, ChatGPTModelUsage>>
  readonly reachedType?: string
}

export type AuthState =
  | "configured"
  | "missing"
  | "api-key"
  | "unsupported"
  | "resolve-error"
  | "expired"

export interface AuthSnapshot {
  readonly state: AuthState
  readonly integrationID?: string
  readonly label?: string
  readonly methodID?: string
  readonly expiresAt?: number
  readonly message?: string
}

export interface QuotaErrorSnapshot {
  readonly message: string
  readonly at: string
  readonly status?: number
  readonly code?: string
}

export interface QuotaSnapshot {
  readonly version: 1
  readonly revision: number
  readonly updatedAt: string
  readonly auth: AuthSnapshot
  readonly usage?: ChatGPTUsage
  readonly lastSuccessAt?: string
  readonly error?: QuotaErrorSnapshot
}

const WINDOW_KIND_BY_DURATION: Readonly<Record<number, Exclude<QuotaWindowKey, "codeReview">>> = {
  18000: "hourly",
  604800: "weekly",
  2628000: "monthly",
}

const WINDOW_LABEL: Readonly<Record<QuotaWindowKey, string>> = {
  hourly: "5h",
  weekly: "Weekly",
  monthly: "Monthly",
  codeReview: "Code review",
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function positiveSeconds(value: unknown): number | undefined {
  const seconds = finiteNumber(value)
  return seconds !== undefined && seconds > 0 ? seconds : undefined
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

function isoFromMilliseconds(milliseconds: number): string | undefined {
  if (!Number.isFinite(milliseconds) || milliseconds <= 0) return undefined
  const date = new Date(milliseconds)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

function resetTimeIso(window: Record<string, unknown>, observedAtMs: number): string | undefined {
  const resetAt = positiveSeconds(window.reset_at)
  const resetAfter = positiveSeconds(window.reset_after_seconds)
  return (
    (resetAt === undefined ? undefined : isoFromMilliseconds(Math.round(resetAt * 1000))) ??
    (resetAfter === undefined
      ? undefined
      : isoFromMilliseconds(observedAtMs + Math.round(resetAfter * 1000)))
  )
}

interface ParsedWindowValue {
  readonly percentUsed: number
  readonly percentRemaining: number
  readonly resetAt?: string
}

function parseWindowValue(
  window: unknown,
  observedAtMs: number,
  percentField: "used_percent" | "remaining_percent" = "used_percent",
): ParsedWindowValue | undefined {
  if (!isRecord(window)) return undefined
  const percent = finiteNumber(window[percentField])
  if (percent === undefined) return undefined
  const percentRemaining = clampPercent(percentField === "used_percent" ? 100 - percent : percent)
  return {
    percentUsed: clampPercent(percentField === "used_percent" ? percent : 100 - percent),
    percentRemaining,
    ...(resetTimeIso(window, observedAtMs) ? { resetAt: resetTimeIso(window, observedAtMs) } : {}),
  }
}

function parseRateLimitWindow(
  window: unknown,
  observedAtMs: number,
): { readonly kind: Exclude<QuotaWindowKey, "codeReview">; readonly value: QuotaWindow } | undefined {
  if (!isRecord(window) || typeof window.limit_window_seconds !== "number") return undefined
  const durationSeconds = window.limit_window_seconds
  const kind = WINDOW_KIND_BY_DURATION[durationSeconds]
  const parsed = kind ? parseWindowValue(window, observedAtMs) : undefined
  if (!kind || !parsed) return undefined

  let startedAt: string | undefined
  const endsAtMs = parsed.resetAt ? Date.parse(parsed.resetAt) : Number.NaN
  const startedAtMs = endsAtMs - durationSeconds * 1000
  if (Number.isFinite(startedAtMs) && startedAtMs < observedAtMs && observedAtMs < endsAtMs) {
    startedAt = new Date(startedAtMs).toISOString()
  }

  return {
    kind,
    value: {
      key: kind,
      label: WINDOW_LABEL[kind],
      percentUsed: parsed.percentUsed,
      percentRemaining: parsed.percentRemaining,
      durationSeconds,
      ...(startedAt ? { startedAt } : {}),
      ...(parsed.resetAt ? { resetAt: parsed.resetAt } : {}),
    },
  }
}

function parseCodeReviewWindow(window: unknown, observedAtMs: number): QuotaWindow | undefined {
  const parsed = parseWindowValue(window, observedAtMs)
  if (!parsed) return undefined
  return {
    key: "codeReview",
    label: WINDOW_LABEL.codeReview,
    percentUsed: parsed.percentUsed,
    percentRemaining: parsed.percentRemaining,
    ...(parsed.resetAt ? { resetAt: parsed.resetAt } : {}),
  }
}

function parseMonthlySpendWindow(window: unknown, observedAtMs: number): QuotaWindow | undefined {
  const parsed = parseWindowValue(window, observedAtMs, "remaining_percent")
  if (!parsed) return undefined
  return {
    key: "monthly",
    label: WINDOW_LABEL.monthly,
    percentUsed: parsed.percentUsed,
    percentRemaining: parsed.percentRemaining,
    ...(parsed.resetAt ? { resetAt: parsed.resetAt } : {}),
  }
}

function decimalString(value: unknown): string | undefined {
  return typeof value === "string" && /^(?:0|[1-9]\d*)(?:\.\d+)?$/u.test(value) ? value : undefined
}

function parseCredits(value: unknown): ChatGPTCredits | undefined {
  if (!isRecord(value)) return undefined
  const balance = decimalString(value.balance)
  return {
    hasCredits: value.has_credits === true,
    unlimited: value.unlimited === true,
    ...(balance !== undefined ? { balance } : {}),
  }
}

function parseModelUsage(value: unknown): Readonly<Record<string, ChatGPTModelUsage>> {
  if (!isRecord(value)) return {}
  const parsed: Record<string, ChatGPTModelUsage> = {}
  for (const [model, entry] of Object.entries(value)) {
    if (!isRecord(entry)) continue
    const item: {
      available?: boolean
      availableAt?: string
      creditsWouldEnable?: boolean
    } = {}
    if (typeof entry.available === "boolean") item.available = entry.available
    if (typeof entry.available_at === "string") item.availableAt = entry.available_at
    if (typeof entry.credits_would_enable === "boolean") item.creditsWouldEnable = entry.credits_would_enable
    if (Object.keys(item).length > 0) parsed[model] = item
  }
  return parsed
}

export function derivePlanLabel(planType: string | undefined): string {
  const normalized = (planType ?? "").trim().toLowerCase()
  if (normalized === "team" || normalized === "business") return "OpenAI Business"
  if (normalized.includes("pro")) return normalized === "prolite" ? "OpenAI Pro Lite" : "OpenAI Pro"
  if (normalized.includes("plus")) return "OpenAI Plus"
  if (planType) return `OpenAI ${planType}`
  return "OpenAI"
}

function usageWindows(data: Record<string, unknown>, observedAtMs: number): QuotaWindow[] {
  const windows: Partial<Record<Exclude<QuotaWindowKey, "codeReview">, QuotaWindow>> = {}
  const conflictingKinds = new Set<Exclude<QuotaWindowKey, "codeReview">>()
  const rateLimit = isRecord(data.rate_limit) ? data.rate_limit : undefined
  for (const window of [rateLimit?.primary_window, rateLimit?.secondary_window]) {
    const parsed = parseRateLimitWindow(window, observedAtMs)
    if (!parsed || conflictingKinds.has(parsed.kind)) continue
    const existing = windows[parsed.kind]
    if (!existing) {
      windows[parsed.kind] = parsed.value
    } else if (
      existing.percentRemaining !== parsed.value.percentRemaining ||
      existing.resetAt !== parsed.value.resetAt
    ) {
      delete windows[parsed.kind]
      conflictingKinds.add(parsed.kind)
    }
  }

  const spendControl = isRecord(data.spend_control) ? data.spend_control : undefined
  const monthly = windows.monthly ?? parseMonthlySpendWindow(spendControl?.individual_limit, observedAtMs)
  if (monthly && !windows.monthly) windows.monthly = monthly

  const rows = [windows.hourly, windows.weekly, windows.monthly].filter(
    (window): window is QuotaWindow => window !== undefined,
  )
  const reviewRateLimit = isRecord(data.code_review_rate_limit) ? data.code_review_rate_limit : undefined
  const codeReview = parseCodeReviewWindow(reviewRateLimit?.primary_window, observedAtMs)
  if (codeReview) rows.push(codeReview)
  return rows
}

/**
 * Parses ChatGPT's usage payload into the small whitelist the plugin may expose to a window.
 * Account ids, email, user ids, promotion payloads and every unknown field are deliberately dropped.
 */
export function parseChatGPTUsage(data: unknown, observedAtMs = Date.now()): ChatGPTUsage | undefined {
  if (!isRecord(data)) return undefined
  const windows = usageWindows(data, observedAtMs)
  const credits = parseCredits(data.credits)
  const modelUsage = parseModelUsage(data.model_usage)
  if (windows.length === 0 && credits === undefined && Object.keys(modelUsage).length === 0) return undefined
  const planType = typeof data.plan_type === "string" ? data.plan_type : undefined
  return {
    ...(planType ? { planType } : {}),
    planLabel: derivePlanLabel(planType),
    windows,
    ...(credits ? { credits } : {}),
    modelUsage,
    ...(typeof data.rate_limit_reached_type === "string"
      ? { reachedType: data.rate_limit_reached_type }
      : {}),
  }
}

/** The usage window represented by the composer pill: the tightest non-review window first. */
export function selectPillWindow(usage: ChatGPTUsage | undefined): QuotaWindow | undefined {
  if (!usage || usage.windows.length === 0) return undefined
  const subscription = usage.windows.filter((window) => window.key !== "codeReview")
  const candidates = subscription.length > 0 ? subscription : usage.windows
  return [...candidates].sort((left, right) => left.percentRemaining - right.percentRemaining)[0]
}

export function parseJwtPayload(token: string): Record<string, unknown> | undefined {
  const parts = token.split(".")
  if (parts.length !== 3) return undefined
  try {
    const base64 = (parts[1] ?? "").replace(/-/gu, "+").replace(/_/gu, "/")
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
    const binary = atob(padded)
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

export function chatGPTAccountID(token: string, fields: Readonly<Record<string, unknown>>): string | undefined {
  const claims = parseJwtPayload(token)
  const auth = isRecord(claims?.["https://api.openai.com/auth"]) ? claims["https://api.openai.com/auth"] : undefined
  const claimAccountID = typeof auth?.chatgpt_account_id === "string" ? auth.chatgpt_account_id : undefined
  const metadataAccountID =
    typeof fields.accountId === "string"
      ? fields.accountId
      : typeof fields.accountID === "string"
        ? fields.accountID
        : undefined
  return claimAccountID ?? metadataAccountID
}
