import { createMemo, For, Show } from "solid-js"
import { usePlugin, type ComposerPillView, type SessionRef } from "@opencode/plugin/gui"
import type { DashboardState, Translate } from "./state.js"
import { percent as formatPercentText } from "./format.js"
import {
  selectPillWindow,
  type ChatGPTUsage,
  type QuotaSnapshot,
  type QuotaWindow,
} from "../src/shared/quota.js"

function compactWindowKey(key: QuotaWindow["key"]): string {
  if (key === "hourly") return "5h"
  if (key === "weekly") return "7d"
  if (key === "monthly") return "mo"
  return "CR"
}

function quotaTone(window: QuotaWindow): "success" | "warning" | "danger" {
  if (window.percentRemaining <= 10) return "danger"
  if (window.percentRemaining <= 30) return "warning"
  return "success"
}

function windowLabel(window: QuotaWindow, t: Translate): string {
  return t(`quota.window.${window.key}`)
}

function formatReset(resetAt: string | undefined, nowMs: number, t: Translate): string {
  if (!resetAt) return t("quota.resetUnknown")
  const resetMs = Date.parse(resetAt)
  if (!Number.isFinite(resetMs)) return t("quota.resetUnknown")
  const difference = resetMs - nowMs
  if (difference <= 0) return t("quota.resetDue")
  const minutes = Math.floor(difference / 60_000)
  if (minutes < 1) return t("quota.resetUnderMinute")
  if (minutes < 60) return t("quota.resetMinutes", { minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t("quota.resetHours", { hours, minutes: minutes % 60 })
  const days = Math.floor(hours / 24)
  return t("quota.resetDays", { days, hours: hours % 24 })
}

function formatTime(iso: string | undefined, t: Translate): string {
  if (!iso) return t("quota.never")
  const timestamp = Date.parse(iso)
  if (!Number.isFinite(timestamp)) return t("quota.unknownTime")
  return new Date(timestamp).toLocaleString()
}

function authText(snapshot: QuotaSnapshot | undefined, t: Translate): string {
  if (!snapshot) return t("quota.checkingLogin")
  if (snapshot.auth.state === "configured") return snapshot.auth.label ?? t("quota.oauthLogin")
  return snapshot.auth.message ?? t("quota.noCompatibleLogin")
}

function errorText(snapshot: QuotaSnapshot | undefined, failure: string | undefined): string | undefined {
  return failure ?? snapshot?.error?.message
}

function statusDetail(snapshot: QuotaSnapshot | undefined, t: Translate): string {
  if (!snapshot) return t("quota.firstCheck")
  if (snapshot.usage) return snapshot.error ? t("quota.stale") : t("quota.live")
  return authText(snapshot, t)
}

function creditsText(usage: ChatGPTUsage | undefined, t: Translate): string | undefined {
  const credits = usage?.credits
  if (!credits) return undefined
  if (credits.unlimited) return t("quota.creditsUnlimited")
  if (!credits.hasCredits) return t("quota.creditsNone")
  return credits.balance ?? t("quota.creditsAvailable")
}

function modelEntries(usage: ChatGPTUsage | undefined, t: Translate): readonly [string, string][] {
  return Object.entries(usage?.modelUsage ?? {}).map(([model, state]) => {
    if (state.available === false) {
      return [model, state.creditsWouldEnable ? t("quota.modelBlockedCredits") : t("quota.modelUnavailable")] as const
    }
    return [model, state.available === true ? t("quota.modelAvailable") : t("quota.modelReported")] as const
  })
}

export function quotaPillView(snapshot: QuotaSnapshot | undefined, failure: string | undefined, t: Translate, compact = false): ComposerPillView {
  const usageWindow = selectPillWindow(snapshot?.usage)
  if (usageWindow) {
    const error = errorText(snapshot, failure)
    const value = `${formatPercentText(usageWindow.percentRemaining)} ${compactWindowKey(usageWindow.key)}`
    return {
      label: compact ? value : `GPT ${value}`,
      icon: "window-analytics",
      tone: error ? "warning" : quotaTone(usageWindow),
      title: t("quota.remainingTitle", { window: windowLabel(usageWindow, t), percent: formatPercentText(usageWindow.percentRemaining) }),
    }
  }
  if (!snapshot) return { label: "GPT …", icon: "window-analytics", title: t("quota.title") }
  if (snapshot.auth.state === "unsupported") {
    return { label: "GPT n/a", icon: "window-analytics", tone: "warning", title: authText(snapshot, t) }
  }
  if (snapshot.auth.state === "missing" || snapshot.auth.state === "api-key") {
    return { label: "GPT login", icon: "window-analytics", tone: "warning", title: authText(snapshot, t) }
  }
  return { label: "GPT err", icon: "window-analytics", tone: "danger", title: errorText(snapshot, failure) ?? authText(snapshot, t) }
}

function WindowList(props: {
  readonly state: DashboardState
  readonly usage: () => ChatGPTUsage | undefined
}) {
  const t = props.state.t
  return (
    <div class="ocd-windows">
      <For each={props.usage()?.windows ?? []}>
        {(window) => (
          <div class="ocd-window">
            <div class="ocd-window-head">
              <span>{windowLabel(window, t)}</span>
              <strong>{t("quota.left", { percent: formatPercentText(window.percentRemaining) })}</strong>
            </div>
            <div class="ocd-meter" aria-hidden="true">
              <div class={`ocd-meter-fill ${quotaTone(window)}`} style={{ width: formatPercentText(window.percentRemaining) }} />
            </div>
            <div class="ocd-window-meta">
              <span>{t("quota.used", { percent: formatPercentText(window.percentUsed) })}</span>
              <span>{formatReset(window.resetAt, props.state.now(), t)}</span>
            </div>
          </div>
        )}
      </For>
      <Show when={(props.usage()?.windows.length ?? 0) === 0}>
        <div class="ocd-empty-inline">{t("quota.noWindows")}</div>
      </Show>
    </div>
  )
}

export function QuotaPopover(props: {
  readonly state: DashboardState
  readonly close: () => void
  readonly session?: SessionRef
  readonly openDetails: (session: SessionRef | undefined) => void
}) {
  const ctx = usePlugin()
  const t = props.state.t
  const usage = createMemo(() => props.state.quota()?.usage)
  return (
    <div class="ocd-popover">
      <div class="ocd-heading">
        <div class="ocd-heading-copy">
          <h3 class="ocd-title">{t("quota.title")}</h3>
          <p class="ocd-plan">{usage()?.planLabel ?? authText(props.state.quota(), t)}</p>
        </div>
        <ctx.ui.IconButton icon="refresh" label={t("quota.refresh")} size="small" busy={props.state.quotaRefreshing()} onClick={() => void props.state.refreshQuota()} />
      </div>

      <Show when={errorText(props.state.quota(), props.state.quotaFailure())}>{(message) => <div class="ocd-error">{message()}</div>}</Show>

      <Show
        when={usage()}
        fallback={
          <div class="ocd-empty">
            <p class="ocd-empty-title">{t("quota.noData")}</p>
            <p class="ocd-status-detail">{statusDetail(props.state.quota(), t)}</p>
          </div>
        }
      >
        <div class="ocd-section">
          <WindowList state={props.state} usage={usage} />
        </div>
      </Show>

      <div class="ocd-section">
        <div class="ocd-meta-row">
          <span class="ocd-meta-label">{t("quota.login")}</span>
          <span class="ocd-meta-value">{authText(props.state.quota(), t)}</span>
        </div>
        <Show when={creditsText(usage(), t)}>
          {(text) => (
            <div class="ocd-meta-row">
              <span class="ocd-meta-label">{t("quota.credits")}</span>
              <span class="ocd-meta-value">{text()}</span>
            </div>
          )}
        </Show>
        <div class="ocd-actions">
          <ctx.ui.Button size="small" variant="ghost-muted" icon="layout-right" onClick={() => {
            props.close()
            props.openDetails(props.session)
          }}>
            {t("quota.openDetails")}
          </ctx.ui.Button>
        </div>
      </div>
    </div>
  )
}

export function QuotaPanel(props: { readonly state: DashboardState }) {
  const t = props.state.t
  const usage = createMemo(() => props.state.quota()?.usage)
  const models = createMemo(() => modelEntries(usage(), t).slice(0, 6))
  return (
    <div class="ocd-quota-view">
      <div class="ocd-heading">
        <div class="ocd-heading-copy">
          <h2 class="ocd-title">{t("quota.panelTitle")}</h2>
          <p class="ocd-plan">{usage()?.planLabel ?? authText(props.state.quota(), t)}</p>
          <p class="ocd-updated">{t("quota.updatedAt", { time: formatTime(props.state.quota()?.updatedAt, t) })}</p>
        </div>
        <QuotaRefreshButton state={props.state} />
      </div>

      <Show when={errorText(props.state.quota(), props.state.quotaFailure())}>{(message) => <div class="ocd-error">{message()}</div>}</Show>

      <Show
        when={usage()}
        fallback={
          <div class="ocd-empty">
            <p class="ocd-empty-title">{t("quota.unavailable")}</p>
            <p class="ocd-status-detail">{statusDetail(props.state.quota(), t)}</p>
          </div>
        }
      >
        <section class="ocd-section">
          <div class="ocd-section-head">
            <h3 class="ocd-section-title">{t("quota.rateLimits")}</h3>
          </div>
          <WindowList state={props.state} usage={usage} />
        </section>

        <Show when={creditsText(usage(), t) || models().length > 0}>
          <section class="ocd-section">
            <h3 class="ocd-section-title">{t("quota.account")}</h3>
            <Show when={creditsText(usage(), t)}>
              {(text) => (
                <div class="ocd-meta-row">
                  <span class="ocd-meta-label">{t("quota.credits")}</span>
                  <span class="ocd-meta-value">{text()}</span>
                </div>
              )}
            </Show>
            <Show when={models().length > 0}>
              <ul class="ocd-model-list">
                <For each={models()}>{([model, state]) => <li><code>{model}</code><span>{state}</span></li>}</For>
              </ul>
            </Show>
          </section>
        </Show>
      </Show>

      <section class="ocd-section">
        <h3 class="ocd-section-title">{t("quota.diagnostics")}</h3>
        <div class="ocd-meta-row">
          <span class="ocd-meta-label">{t("quota.loginState")}</span>
          <span class="ocd-meta-value">{props.state.quota()?.auth.state ? t(`quota.auth.${props.state.quota()?.auth.state}`) : t("quota.stateChecking")}</span>
        </div>
        <div class="ocd-meta-row">
          <span class="ocd-meta-label">{t("quota.integration")}</span>
          <span class="ocd-meta-value">{props.state.quota()?.auth.integrationID ?? t("quota.none")}</span>
        </div>
        <div class="ocd-meta-row">
          <span class="ocd-meta-label">{t("quota.method")}</span>
          <span class="ocd-meta-value">{props.state.quota()?.auth.methodID ?? t("quota.unknown")}</span>
        </div>
        <div class="ocd-meta-row">
          <span class="ocd-meta-label">{t("quota.lastSuccess")}</span>
          <span class="ocd-meta-value">{formatTime(props.state.quota()?.lastSuccessAt, t)}</span>
        </div>
      </section>
    </div>
  )
}

function QuotaRefreshButton(props: { readonly state: DashboardState }) {
  const ctx = usePlugin()
  const t = props.state.t
  return (
    <ctx.ui.Button size="small" icon="refresh" busy={props.state.quotaRefreshing()} onClick={() => void props.state.refreshQuota()}>
      {t("quota.refreshAction")}
    </ctx.ui.Button>
  )
}
