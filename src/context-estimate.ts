import {
  METRICS_CATEGORY_ORDER,
  type ContextEstimate,
  type ContextEstimateItem,
  type MetricsCategory,
  type MetricsModelRef,
} from "./shared/metrics.js"

interface SystemInput {
  readonly text?: unknown
  readonly metadata?: unknown
}

interface MessageInput {
  readonly role?: unknown
  readonly content?: unknown
}

interface ToolInput {
  readonly description?: unknown
  readonly input?: unknown
}

export interface ContextEstimateInput {
  readonly sessionID: string
  readonly system: readonly SystemInput[]
  readonly messages: readonly MessageInput[]
  readonly tools: Readonly<Record<string, ToolInput>>
  readonly agent?: string
  readonly model?: MetricsModelRef
}

const CJK = (code: number) =>
  (code >= 0x2e80 && code <= 0x9fff) ||
  (code >= 0xac00 && code <= 0xd7af) ||
  (code >= 0xf900 && code <= 0xfaff) ||
  (code >= 0xff00 && code <= 0xffef)

export function estimateTokens(text: string): number {
  if (!text) return 0
  let cjk = 0
  for (let index = 0; index < text.length; index += 1) {
    if (CJK(text.charCodeAt(index))) cjk += 1
  }
  return Math.ceil(cjk + (text.length - cjk) / 4)
}

function stringify(value: unknown): string {
  if (typeof value === "string") return value
  if (value === undefined || value === null) return ""
  try {
    return JSON.stringify(value) ?? ""
  } catch {
    return String(value)
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined
}

function resultText(value: unknown): string {
  const entry = record(value)
  if (entry) {
    if (entry.type === "text" && typeof entry.value === "string") return entry.value
    if (entry.type === "json") return stringify(entry.value)
  }
  return stringify(value)
}

function systemLabel(part: SystemInput, index: number): string {
  const experimental = record(record(part.metadata)?.experimental)
  const instructions = experimental?.instructions
  if (Array.isArray(instructions) && instructions.length > 0) {
    const keys = instructions
      .map((entry) => record(entry)?.key)
      .filter((key): key is string => typeof key === "string" && key.length > 0)
    if (keys.length > 0) return keys.join(", ")
  }
  return `System prompt ${index + 1}`
}

function partsOf(content: unknown): readonly Record<string, unknown>[] {
  if (typeof content === "string") return [{ type: "text", text: content }]
  if (!Array.isArray(content)) return []
  return content.map((part) => record(part)).filter((part): part is Record<string, unknown> => part !== undefined)
}

function textOf(part: Record<string, unknown>): string {
  return typeof part.text === "string" ? part.text : ""
}

function nameOf(part: Record<string, unknown>, fallback: string): string {
  return typeof part.name === "string" && part.name ? part.name : fallback
}

function isMediaPart(part: Record<string, unknown>): boolean {
  const type = typeof part.type === "string" ? part.type : ""
  return type === "image" || type === "media" || type === "file"
}

export function estimateContextComposition(
  input: ContextEstimateInput,
  options: { readonly at: number; readonly kind: "primary" | "compaction" },
): ContextEstimate {
  const byCategory = Object.fromEntries(METRICS_CATEGORY_ORDER.map((category) => [category, 0])) as Record<MetricsCategory, number>
  const items: ContextEstimateItem[] = []

  const addText = (category: MetricsCategory, label: string, text: string) => {
    const tokens = estimateTokens(text)
    if (tokens <= 0) return
    byCategory[category] += tokens
    if (items.length < 160) items.push({ category, label, tokens })
  }
  const addMedia = (category: MetricsCategory, label: string, weight = 1024) => {
    byCategory[category] += weight
    if (items.length < 160) items.push({ category, label, tokens: weight })
  }

  input.system.forEach((part, index) => {
    addText("system", systemLabel(part, index), typeof part.text === "string" ? part.text : "")
  })

  for (const [name, tool] of Object.entries(input.tools)) {
    addText("tools", name, `${name} ${typeof tool.description === "string" ? tool.description : ""} ${stringify(tool.input)}`)
  }

  for (const message of input.messages) {
    const role = typeof message.role === "string" ? message.role : "user"
    const parts = partsOf(message.content)

    if (role === "tool") {
      for (const part of parts) {
        const name = nameOf(part, "tool")
        const text = resultText(part.result)
        if (/^\s*<skill_content\b/.test(text) || name === "skill") addText("skills", name, text)
        else addText("toolResults", name, text)
      }
      continue
    }

    if (role === "assistant") {
      for (const part of parts) {
        const type = typeof part.type === "string" ? part.type : "text"
        if (type === "text") addText("assistant", "Assistant reply", textOf(part))
        else if (type === "reasoning") addText("reasoning", "Reasoning", textOf(part))
        else if (type === "tool-call") addText("toolCalls", nameOf(part, "tool"), `${nameOf(part, "tool")} ${stringify(part.input)}`)
        else if (type === "compaction") addText("injected", "Compaction checkpoint", textOf(part))
      }
      continue
    }

    if (role === "system") {
      for (const part of parts) addText("injected", "Injected system message", textOf(part))
      continue
    }

    const text = parts
      .filter((part) => !part.type || part.type === "text")
      .map((part) => textOf(part))
      .join("\n")
    for (const part of parts) {
      if (isMediaPart(part)) addMedia("user", typeof part.name === "string" ? part.name : "Attachment")
    }
    if (!text) continue

    if (/^\s*<conversation-checkpoint\b/.test(text)) addText("injected", "Conversation checkpoint", text)
    else if (/^\s*<skill_content\b/.test(text)) addText("skills", "Skill content", text)
    else if (/^\s*<context\b/.test(text)) addText("injected", "Injected context", text)
    else addText("user", "User message", text)
  }

  const total = METRICS_CATEGORY_ORDER.reduce((sum, category) => sum + byCategory[category], 0)
  const topItems = items.sort((left, right) => right.tokens - left.tokens).slice(0, 12)
  return {
    at: options.at,
    kind: options.kind,
    ...(input.agent ? { agent: input.agent } : {}),
    ...(input.model ? { model: input.model } : {}),
    total,
    byCategory,
    topItems,
  }
}
