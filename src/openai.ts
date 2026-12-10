import { parseChatGPTUsage, type ChatGPTUsage } from "./shared/quota.js"

export const CHATGPT_USAGE_URL = "https://chatgpt.com/backend-api/wham/usage"
const DEFAULT_TIMEOUT_MS = 12_000
const ERROR_CODE = /^[A-Za-z0-9_.-]{1,64}$/u

export interface ChatGPTOAuthCredential {
  readonly accessToken: string
  readonly accountID?: string
}

export type ChatGPTUsageQueryResult =
  | { readonly ok: true; readonly usage: ChatGPTUsage }
  | {
      readonly ok: false
      readonly message: string
      readonly status?: number
      readonly code?: string
    }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function openAIErrorCode(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body)
    if (!isRecord(parsed) || !isRecord(parsed.error)) return undefined
    const code = parsed.error.code
    return typeof code === "string" && ERROR_CODE.test(code) ? code : undefined
  } catch {
    return undefined
  }
}

function redact(text: string, secrets: readonly (string | undefined)[]): string {
  let result = text
  for (const secret of secrets) {
    if (secret && secret.length >= 8) result = result.split(secret).join("[redacted]")
  }
  return result
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[redacted-email]")
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 240)
}

export function safeQueryError(error: unknown, secrets: readonly (string | undefined)[]): string {
  const text = error instanceof Error ? error.message : String(error)
  return redact(text || "Request failed", secrets)
}

/**
 * Queries ChatGPT's subscription usage endpoint. The access token and account id stay inside this
 * server process; results and errors returned by this function are whitelisted display data.
 */
export async function queryChatGPTUsage(options: {
  readonly credential: ChatGPTOAuthCredential
  readonly timeoutMs?: number
  readonly fetchImpl?: typeof fetch
  readonly nowMs?: number
}): Promise<ChatGPTUsageQueryResult> {
  const { credential } = options
  const fetchImpl = options.fetchImpl ?? fetch
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  const secrets = [credential.accessToken, credential.accountID] as const
  try {
    const response = await fetchImpl(CHATGPT_USAGE_URL, {
      headers: {
        Authorization: `Bearer ${credential.accessToken}`,
        "User-Agent": "OpenCode-Context-Dashboard/0.2",
        ...(credential.accountID ? { "ChatGPT-Account-Id": credential.accountID } : {}),
      },
      signal: controller.signal,
    })
    if (!response.ok) {
      const body = await response.text().catch(() => "")
      const code = openAIErrorCode(body)
      return {
        ok: false,
        status: response.status,
        ...(code ? { code } : {}),
        message: `OpenAI API error ${response.status}${code ? ` (${code})` : ""}`,
      }
    }
    const json: unknown = await response.json()
    const usage = parseChatGPTUsage(json, options.nowMs ?? Date.now())
    if (!usage) return { ok: false, message: "ChatGPT returned no quota data" }
    return { ok: true, usage }
  } catch (error) {
    const message = controller.signal.aborted
      ? `OpenAI quota request timed out after ${Math.round(timeoutMs / 1000)}s`
      : safeQueryError(error, secrets)
    return { ok: false, message }
  } finally {
    clearTimeout(timeout)
  }
}
