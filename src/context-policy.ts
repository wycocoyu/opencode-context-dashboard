export type ContextStrategy = "inherit" | "subscription" | "conservative" | "extended" | "maximum"

export const CONTEXT_STRATEGIES: readonly ContextStrategy[] = ["inherit", "subscription", "conservative", "extended", "maximum"]

export interface ModelLimitLike {
  readonly context: number
  readonly input?: number
  readonly output: number
}

export interface ContextPolicyModelLike {
  readonly id: string
  readonly providerID: string
  readonly modelID?: string
  readonly name?: string
  readonly type?: string
  readonly family?: string
  readonly limit: ModelLimitLike
}

export interface ContextPolicyTarget {
  readonly input: number
  readonly context: number
  readonly output: number
  readonly capInput: number
  readonly familyCapInput?: number
}

const CHATGPT_272_INPUT = 272_000
const CHATGPT_500_INPUT = 500_000
const CHATGPT_MAX_INPUT = 922_000

function positive(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined
}

function inputOf(limit: ModelLimitLike): number {
  return positive(limit.input) ?? Math.max(1, limit.context - limit.output)
}

function gptVersion(id: string): readonly [number, number] | undefined {
  const match = /^gpt-(\d+)(?:\.(\d+))?/u.exec(id)
  if (!match) return undefined
  return [Number(match[1]), Number(match[2] ?? "0")]
}

export function isChatGPTTextModel(model: Pick<ContextPolicyModelLike, "id" | "modelID" | "providerID" | "type" | "family">): boolean {
  const apiID = model.modelID ?? model.id
  return model.providerID === "openai" && (model.type === undefined || model.type === "chat") && (/^gpt-/u.test(apiID) || model.family?.startsWith("gpt-") === true)
}

export function subscriptionInputCap(model: Pick<ContextPolicyModelLike, "id" | "modelID" | "family">): number {
  const apiID = model.modelID ?? model.id
  const key = `${apiID} ${model.family ?? ""}`
  if (key.includes("astra")) return CHATGPT_272_INPUT
  const version = gptVersion(apiID)
  if (!version) return CHATGPT_500_INPUT
  const [major, minor] = version
  return major > 6 || (major === 6 && minor >= 1) ? CHATGPT_500_INPUT : CHATGPT_272_INPUT
}

function requestedInputCap(strategy: Exclude<ContextStrategy, "inherit">, model: ContextPolicyModelLike): number {
  if (strategy === "conservative") return CHATGPT_272_INPUT
  if (strategy === "extended") return CHATGPT_500_INPUT
  if (strategy === "maximum") return CHATGPT_MAX_INPUT
  return subscriptionInputCap(model)
}

export function contextPolicyTarget(
  model: ContextPolicyModelLike,
  strategy: ContextStrategy,
  sourceLimit?: ModelLimitLike,
): ContextPolicyTarget | undefined {
  if (strategy === "inherit" || !isChatGPTTextModel(model)) return undefined
  const familyCapInput = subscriptionInputCap(model)
  const requested = requestedInputCap(strategy, model)
  const sourceInput = sourceLimit ? inputOf(sourceLimit) : undefined
  const sourceContext = sourceLimit?.context
  const output = model.limit.output
  const physicalInput = strategy === "maximum" ? (sourceInput ?? CHATGPT_MAX_INPUT) : Math.min(requested, sourceInput ?? requested)
  const input = Math.max(1, Math.floor(physicalInput))
  const context = strategy === "maximum" && sourceContext !== undefined ? sourceContext : input + output
  return { input, context, output, capInput: requested, familyCapInput }
}

export function isContextStrategy(value: unknown): value is ContextStrategy {
  return typeof value === "string" && (CONTEXT_STRATEGIES as readonly string[]).includes(value)
}
