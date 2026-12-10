import type { Plugin } from "@opencode/plugin"
import { chatGPTAccountID, isRecord } from "./shared/quota.js"

export const OPENAI_INTEGRATION_IDS = ["openai", "codex", "chatgpt"] as const
const TOKEN_SHARING_METHOD_ID = "chatgpt-token-sharing"

export type ResolvedOpenAILogin =
  | {
      readonly state: "oauth"
      readonly integrationID: string
      readonly label: string
      readonly methodID?: string
      readonly accessToken: string
      readonly refreshToken?: string
      readonly expiresAt?: number
      readonly accountID?: string
    }
  | {
      readonly state: "missing" | "api-key" | "unsupported" | "resolve-error" | "expired"
      readonly integrationID?: string
      readonly label?: string
      readonly methodID?: string
      readonly expiresAt?: number
      readonly message?: string
    }

type Integration = Plugin.Context["integration"]

function trimmedText(value: unknown): string | undefined {
  return typeof value === "string" ? value.trim() || undefined : undefined
}

function cleanError(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error)
  return text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [redacted]")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu, "[redacted-email]")
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 240)
}

function flattenedFields(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) return {}
  const metadata = isRecord(value.metadata) ? value.metadata : {}
  return { ...metadata, ...value }
}

function resolutionFailure(
  integrationID: string,
  label: string,
  error: unknown,
): ResolvedOpenAILogin {
  return {
    state: "resolve-error",
    integrationID,
    label,
    message: `OpenCode could not resolve the OpenAI login: ${cleanError(error) || "unknown error"}`,
  }
}

async function resolveOne(
  integration: Integration,
  integrationID: string,
): Promise<ResolvedOpenAILogin | undefined> {
  let connection: Awaited<ReturnType<Integration["connection"]["active"]>>
  try {
    connection = await integration.connection.active(integrationID)
  } catch (error) {
    return {
      state: "resolve-error",
      integrationID,
      message: `OpenCode could not read the active OpenAI login: ${cleanError(error) || "unknown error"}`,
    }
  }
  if (!connection || connection.type !== "credential") return undefined

  const label = connection.label
  if (connection.method === "key") {
    return {
      state: "api-key",
      integrationID,
      label,
      message: "ChatGPT subscription quota needs an OAuth sign-in; API keys do not expose it",
    }
  }
  if (connection.method !== "oauth") {
    return {
      state: "unsupported",
      integrationID,
      label,
      message: "This OpenAI connection type does not expose ChatGPT subscription quota",
    }
  }

  let value: Awaited<ReturnType<Integration["connection"]["resolve"]>>
  try {
    value = await integration.connection.resolve(connection)
  } catch (error) {
    return resolutionFailure(integrationID, label, error)
  }
  if (!value) {
    return resolutionFailure(integrationID, label, new Error("OpenCode returned no login"))
  }
  if (value.type === "key") {
    return {
      state: "api-key",
      integrationID,
      label,
      message: "ChatGPT subscription quota needs an OAuth sign-in; API keys do not expose it",
    }
  }
  if (value.type !== "oauth") {
    return {
      state: "unsupported",
      integrationID,
      label,
      message: "This OpenAI connection type does not expose ChatGPT subscription quota",
    }
  }

  const fields = flattenedFields(value)
  const methodID = trimmedText(fields.methodID) ?? trimmedText(value.methodID)
  if (methodID === TOKEN_SHARING_METHOD_ID) {
    return {
      state: "unsupported",
      integrationID,
      label,
      methodID,
      message: "ChatGPT quota is unavailable for Sign in with ChatGPT token sharing",
    }
  }

  const accessToken = trimmedText(value.access)
  if (!accessToken) {
    return {
      state: "resolve-error",
      integrationID,
      label,
      methodID,
      message: "The OAuth login has no access token",
    }
  }
  const refreshToken = trimmedText(value.refresh)
  const expiresAt = typeof value.expires === "number" && Number.isFinite(value.expires) ? value.expires : undefined
  const common = {
    integrationID,
    label,
    ...(methodID ? { methodID } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
  }
  if (expiresAt !== undefined && expiresAt < Date.now()) {
    return {
      state: "expired",
      ...common,
      message: "The OpenAI OAuth token is expired",
    }
  }

  return {
    state: "oauth",
    ...common,
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    ...(chatGPTAccountID(accessToken, fields) ? { accountID: chatGPTAccountID(accessToken, fields) } : {}),
  }
}

/**
 * Resolves the active OpenAI-family login through OpenCode's integration API. OpenCode owns token
 * refresh; this function never reads the credential database directly and never persists a secret.
 */
export async function resolveOpenAILogin(integration: Integration): Promise<ResolvedOpenAILogin> {
  let firstFailure: ResolvedOpenAILogin | undefined
  for (const integrationID of OPENAI_INTEGRATION_IDS) {
    const resolved = await resolveOne(integration, integrationID)
    if (!resolved) continue
    if (resolved.state === "oauth") return resolved
    firstFailure ??= resolved
  }
  return (
    firstFailure ?? {
      state: "missing",
      message: "No active OpenAI, Codex or ChatGPT OAuth login was found in OpenCode",
    }
  )
}
