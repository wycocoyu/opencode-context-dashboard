import { createMemo, For, Show } from "solid-js"
import type { ContextStrategy } from "../src/context-policy.js"
import type { DashboardState, Translate } from "./state.js"
import { compactNumber } from "./format.js"

const STRATEGIES: readonly ContextStrategy[] = ["inherit", "subscription", "conservative", "extended", "maximum"]

export function contextPolicyLabel(strategy: ContextStrategy | undefined, t: Translate): string {
  return t(`policy.${strategy ?? "inherit"}.label`)
}

export function ContextPolicyCard(props: { readonly state: DashboardState }) {
  const policy = createMemo(() => props.state.contextPolicy())
  const current = createMemo(() => policy()?.strategy ?? "inherit")
  return (
    <section class="ocd-section">
      <div class="ocd-section-head">
        <h3 class="ocd-section-title">{props.state.t("policy.title")}</h3>
        <span class="ocd-section-value">{contextPolicyLabel(current(), props.state.t)}</span>
      </div>
      <p class="ocd-policy-detail">{props.state.t("policy.detail")}</p>
      <Show when={props.state.contextPolicyFailure()}>{(message) => <div class="ocd-error">{message()}</div>}</Show>
      <div class="ocd-policy-grid">
        <For each={STRATEGIES}>
          {(strategy) => (
            <button
              class={current() === strategy ? "active" : ""}
              disabled={props.state.contextPolicySaving() || current() === strategy}
              onClick={() => void props.state.setContextPolicy(strategy)}
            >
              <strong>{props.state.t(`policy.${strategy}.label`)}</strong>
              <span>{props.state.t(`policy.${strategy}.detail`)}</span>
            </button>
          )}
        </For>
      </div>
      <div class="ocd-policy-notes">
        <span>{props.state.t("policy.appliesFuture")}</span>
        <span>{props.state.t("policy.configOverride")}</span>
        <Show when={policy() && !policy()?.auth.chatgpt}>
          <span>{props.state.t("policy.apiKeyInactive")}</span>
        </Show>
        <Show when={current() === "maximum"}>
          <span>{props.state.t("policy.maximumWarning")}</span>
        </Show>
      </div>
      <Show when={(policy()?.models.length ?? 0) > 0}>
        <div class="ocd-policy-models">
          <div class="ocd-policy-models-title">{props.state.t("policy.affectedModels")}</div>
          <For each={policy()?.models.slice(0, 6) ?? []}>
            {(model) => (
              <div class="ocd-policy-model-row">
                <span>{model.id}</span>
                <strong>
                  {props.state.t("policy.inputTotal", { input: compactNumber(model.input), context: compactNumber(model.context) })}
                  <Show when={model.overridden}><em> · {props.state.t("policy.overridden")}</em></Show>
                </strong>
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}
