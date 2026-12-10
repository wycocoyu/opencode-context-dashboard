import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import {
  Command,
  ComposerPill,
  MenuItem,
  Panel,
  Plugin,
  Style,
  type ComposerPillMenuProps,
  type ComposerPillProps,
  type ComposerPillView,
  type SessionRef,
} from "@opencode/plugin/gui"
import { DashboardRpc } from "../src/shared/rpc.js"
import {
  selectPillWindow,
  type ChatGPTUsage,
  type QuotaSnapshot,
  type QuotaWindow,
} from "../src/shared/quota.js"

const PANEL_ID = "quota"
const PANEL_KEY = `opencode-context-dashboard:${PANEL_ID}`
const TAB = { id: PANEL_ID, title: "ChatGPT quota" } as const

type SnapshotOutput = { readonly snapshot: QuotaSnapshot }

type SnapshotAccessor = () => QuotaSnapshot | undefined
type BooleanAccessor = () => boolean
type NumberAccessor = () => number
type TextAccessor = () => string | undefined

function percentText(value: number): string {
  return `${Math.max(0, Math.min(100, Math.round(value)))}%`
}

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

function formatReset(resetAt: string | undefined, nowMs: number): string {
  if (!resetAt) return "reset time unknown"
  const resetMs = Date.parse(resetAt)
  if (!Number.isFinite(resetMs)) return "reset time unknown"
  const difference = resetMs - nowMs
  if (difference <= 0) return "reset due"
  const minutes = Math.floor(difference / 60_000)
  if (minutes < 1) return "resets in <1m"
  if (minutes < 60) return `resets in ${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `resets in ${hours}h ${minutes % 60}m`
  const days = Math.floor(hours / 24)
  return `resets in ${days}d ${hours % 24}h`
}

function formatTime(iso: string | undefined): string {
  if (!iso) return "never"
  const timestamp = Date.parse(iso)
  if (!Number.isFinite(timestamp)) return "unknown"
  return new Date(timestamp).toLocaleString()
}

function authText(snapshot: QuotaSnapshot | undefined): string {
  if (!snapshot) return "Checking ChatGPT login…"
  if (snapshot.auth.state === "configured") return snapshot.auth.label ?? "OpenAI OAuth login"
  return snapshot.auth.message ?? "No compatible OpenAI OAuth login"
}

function errorText(snapshot: QuotaSnapshot | undefined, failure: string | undefined): string | undefined {
  return failure ?? snapshot?.error?.message
}

function isSnapshotOutput(value: unknown): value is SnapshotOutput {
  return typeof value === "object" && value !== null && "snapshot" in value
}

function WindowList(props: {
  readonly usage: () => ChatGPTUsage | undefined
  readonly now: NumberAccessor
  readonly compact?: boolean
}) {
  return (
    <div class="ocd-windows">
      <For each={props.usage()?.windows ?? []}>
        {(window) => (
          <div class="ocd-window">
            <div class="ocd-window-head">
              <span>{window.label}</span>
              <strong>{percentText(window.percentRemaining)} left</strong>
            </div>
            <div class="ocd-meter" aria-hidden="true">
              <div class={`ocd-meter-fill ${quotaTone(window)}`} style={{ width: percentText(window.percentRemaining) }} />
            </div>
            <div class="ocd-window-meta">
              <span>{percentText(window.percentUsed)} used</span>
              <span>{formatReset(window.resetAt, props.now())}</span>
            </div>
          </div>
        )}
      </For>
      <Show when={(props.usage()?.windows.length ?? 0) === 0}>
        <div class="ocd-empty-inline">No quota windows in the latest response.</div>
      </Show>
    </div>
  )
}

function statusDetail(snapshot: QuotaSnapshot | undefined): string {
  if (!snapshot) return "The first quota check is still running."
  if (snapshot.usage) {
    return snapshot.error
      ? "Showing the last successful quota snapshot. Refresh failed after it was captured."
      : "Live quota from your ChatGPT subscription."
  }
  return authText(snapshot)
}

function creditsText(usage: ChatGPTUsage | undefined): string | undefined {
  const credits = usage?.credits
  if (!credits) return undefined
  if (credits.unlimited) return "Credits: unlimited"
  if (!credits.hasCredits) return "Credits: none"
  return `Credits: ${credits.balance ?? "available"}`
}

function modelEntries(usage: ChatGPTUsage | undefined): readonly [string, string][] {
  return Object.entries(usage?.modelUsage ?? {}).map(([model, state]) => {
    if (state.available === false) {
      return [model, state.creditsWouldEnable ? "blocked; credits may enable" : "unavailable"] as const
    }
    return [model, state.available === true ? "available" : "reported"] as const
  })
}

const STYLE = `
.ocd-popover,
.ocd-panel {
  --ocd-text: var(--v2-text-text-base, #ececec);
  --ocd-muted: var(--v2-text-text-muted, rgba(236, 236, 236, 0.66));
  --ocd-faint: var(--v2-text-text-faint, rgba(236, 236, 236, 0.45));
  --ocd-border: var(--v2-border-border-base, rgba(255, 255, 255, 0.12));
  --ocd-track: color-mix(in srgb, var(--ocd-text) 10%, transparent);
  --ocd-success: var(--v2-state-fg-success, #69c793);
  --ocd-warning: var(--v2-state-fg-warning, #e8b45f);
  --ocd-danger: var(--v2-state-fg-danger, #e36f75);
  color: var(--ocd-text);
  font-size: 12px;
  line-height: 1.35;
}

.ocd-popover {
  display: flex;
  flex-direction: column;
  gap: 10px;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 4px 4px 8px;
}

.ocd-panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 14px;
  width: 100%;
  min-height: 100%;
  padding: 14px;
}

.ocd-heading,
.ocd-section-head,
.ocd-window-head,
.ocd-window-meta,
.ocd-meta-row,
.ocd-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
}

.ocd-heading-copy {
  min-width: 0;
}

.ocd-title {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0;
}

.ocd-plan,
.ocd-updated,
.ocd-window-meta,
.ocd-meta-value,
.ocd-empty-inline,
.ocd-status-detail {
  color: var(--ocd-muted);
}

.ocd-plan,
.ocd-updated,
.ocd-status-detail {
  margin: 2px 0 0;
  font-size: 11px;
}

.ocd-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--ocd-border);
}

.ocd-popover .ocd-section:first-of-type,
.ocd-panel .ocd-section:first-of-type {
  padding-top: 0;
  border-top: 0;
}

.ocd-section-title {
  margin: 0;
  color: var(--ocd-muted);
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.ocd-windows {
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.ocd-window {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-width: 0;
}

.ocd-window-head span,
.ocd-window-head strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-window-head strong {
  font-size: 12px;
  font-weight: 650;
}

.ocd-meter {
  position: relative;
  overflow: hidden;
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: var(--ocd-track);
}

.ocd-meter-fill {
  height: 100%;
  min-width: 2px;
  border-radius: inherit;
  transition: width 180ms ease;
}

.ocd-meter-fill.success { background: var(--ocd-success); }
.ocd-meter-fill.warning { background: var(--ocd-warning); }
.ocd-meter-fill.danger { background: var(--ocd-danger); }

.ocd-window-meta,
.ocd-meta-row {
  font-size: 11px;
}

.ocd-meta-label {
  color: var(--ocd-faint);
}

.ocd-meta-value {
  text-align: right;
}

.ocd-error {
  padding: 8px 9px;
  border: 1px solid color-mix(in srgb, var(--ocd-danger) 42%, transparent);
  border-radius: 7px;
  color: var(--ocd-danger);
  background: color-mix(in srgb, var(--ocd-danger) 10%, transparent);
  overflow-wrap: anywhere;
}

.ocd-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  border: 1px dashed var(--ocd-border);
  border-radius: 8px;
}

.ocd-empty-title {
  margin: 0;
  font-size: 12px;
  font-weight: 650;
}

.ocd-empty-inline {
  font-size: 11px;
}

.ocd-actions {
  justify-content: flex-end;
  margin-top: 2px;
}

.ocd-actions .ocd-action-grow {
  flex: 1 1 auto;
}

.ocd-model-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.ocd-model-list li {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  font-size: 11px;
}

.ocd-model-list code {
  overflow: hidden;
  color: var(--ocd-text);
  font-family: inherit;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ocd-model-list span {
  flex: 0 0 auto;
  color: var(--ocd-muted);
}
`

export default Plugin.define({
  setup(ctx) {
    const rpc = ctx.client.rpc(DashboardRpc)
    const [snapshot, setSnapshot] = createSignal<QuotaSnapshot>()
    const [failure, setFailure] = createSignal<string>()
    const [refreshing, setRefreshing] = createSignal(false)
    const [now, setNow] = createSignal(Date.now())

    async function loadSnapshot() {
      try {
        const output = (await rpc.snapshot({})) as SnapshotOutput
        if (!ctx.signal.aborted) {
          setSnapshot(output.snapshot)
          setFailure(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) {
          setFailure(error instanceof Error ? error.message : "Quota RPC is unavailable")
        }
      }
    }

    async function refreshQuota() {
      if (refreshing()) return
      setRefreshing(true)
      try {
        const output = (await rpc.refresh({ reason: "manual" })) as SnapshotOutput
        if (!ctx.signal.aborted) {
          setSnapshot(output.snapshot)
          setFailure(undefined)
        }
      } catch (error) {
        if (!ctx.signal.aborted) {
          setFailure(error instanceof Error ? error.message : "Quota refresh failed")
        }
      } finally {
        if (!ctx.signal.aborted) setRefreshing(false)
      }
    }

    function openQuotaPanel(session: SessionRef | undefined = ctx.sessions.current()) {
      if (!session) return
      ctx.layout.open(PANEL_KEY, session, { tab: "select" })
    }

    function PopoverContent(props: {
      readonly close: () => void
      readonly session?: SessionRef
    }) {
      const usage = createMemo(() => snapshot()?.usage)
      return (
        <div class="ocd-popover">
          <div class="ocd-heading">
            <div class="ocd-heading-copy">
              <h3 class="ocd-title">ChatGPT quota</h3>
              <p class="ocd-plan">{usage()?.planLabel ?? authText(snapshot())}</p>
            </div>
            <ctx.ui.IconButton icon="refresh" label="Refresh quota" size="small" busy={refreshing()} onClick={() => void refreshQuota()} />
          </div>

          <Show when={errorText(snapshot(), failure())}>{(message) => <div class="ocd-error">{message()}</div>}</Show>

          <Show
            when={usage()}
            fallback={
              <div class="ocd-empty">
                <p class="ocd-empty-title">No quota data yet</p>
                <p class="ocd-status-detail">{statusDetail(snapshot())}</p>
              </div>
            }
          >
            <div class="ocd-section">
              <WindowList usage={usage} now={now} compact />
            </div>
          </Show>

          <div class="ocd-section">
            <div class="ocd-meta-row">
              <span class="ocd-meta-label">Login</span>
              <span class="ocd-meta-value">{authText(snapshot())}</span>
            </div>
            <Show when={creditsText(usage())}>
              {(text) => (
                <div class="ocd-meta-row">
                  <span class="ocd-meta-label">Credits</span>
                  <span class="ocd-meta-value">{text().replace(/^Credits: /, "")}</span>
                </div>
              )}
            </Show>
            <div class="ocd-actions">
              <ctx.ui.Button size="small" variant="ghost-muted" icon="layout-right" onClick={() => {
                props.close()
                openQuotaPanel(props.session)
              }}>
                Open details
              </ctx.ui.Button>
            </div>
          </div>
        </div>
      )
    }

    function PanelContent() {
      const usage = createMemo(() => snapshot()?.usage)
      const models = createMemo(() => modelEntries(usage()).slice(0, 6))
      return (
        <div class="ocd-panel">
          <div class="ocd-heading">
            <div class="ocd-heading-copy">
              <h2 class="ocd-title">ChatGPT subscription quota</h2>
              <p class="ocd-plan">{usage()?.planLabel ?? authText(snapshot())}</p>
              <p class="ocd-updated">Updated {formatTime(snapshot()?.updatedAt)}</p>
            </div>
            <ctx.ui.Button size="small" icon="refresh" busy={refreshing()} onClick={() => void refreshQuota()}>
              Refresh
            </ctx.ui.Button>
          </div>

          <Show when={errorText(snapshot(), failure())}>{(message) => <div class="ocd-error">{message()}</div>}</Show>

          <Show
            when={usage()}
            fallback={
              <div class="ocd-empty">
                <p class="ocd-empty-title">Quota unavailable</p>
                <p class="ocd-status-detail">{statusDetail(snapshot())}</p>
              </div>
            }
          >
            <section class="ocd-section">
              <div class="ocd-section-head">
                <h3 class="ocd-section-title">Rate limits</h3>
              </div>
              <WindowList usage={usage} now={now} />
            </section>

            <Show when={creditsText(usage()) || models().length > 0}>
              <section class="ocd-section">
                <h3 class="ocd-section-title">Account</h3>
                <Show when={creditsText(usage())}>
                  {(text) => (
                    <div class="ocd-meta-row">
                      <span class="ocd-meta-label">Credits</span>
                      <span class="ocd-meta-value">{text().replace(/^Credits: /, "")}</span>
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
            <h3 class="ocd-section-title">Diagnostics</h3>
            <div class="ocd-meta-row">
              <span class="ocd-meta-label">Login state</span>
              <span class="ocd-meta-value">{snapshot()?.auth.state ?? "checking"}</span>
            </div>
            <div class="ocd-meta-row">
              <span class="ocd-meta-label">Integration</span>
              <span class="ocd-meta-value">{snapshot()?.auth.integrationID ?? "none"}</span>
            </div>
            <div class="ocd-meta-row">
              <span class="ocd-meta-label">Method</span>
              <span class="ocd-meta-value">{snapshot()?.auth.methodID ?? "unknown"}</span>
            </div>
            <div class="ocd-meta-row">
              <span class="ocd-meta-label">Last success</span>
              <span class="ocd-meta-value">{formatTime(snapshot()?.lastSuccessAt)}</span>
            </div>
          </section>
        </div>
      )
    }

    ctx.add(Style, STYLE)
    ctx.add(Panel, {
      id: PANEL_ID,
      region: "side",
      width: "narrow",
      list: (input) => (input.open.includes(PANEL_ID) ? [TAB] : []),
      render: () => <PanelContent />,
      mobile: { title: "Quota", order: 30, kind: "menu", icon: "window-analytics" },
    })
    ctx.add(MenuItem, {
      id: "quota",
      menu: "session.panel",
      title: "ChatGPT quota",
      icon: "window-analytics",
      order: 30,
      run: () => openQuotaPanel(),
    })
    ctx.add(Command, {
      id: "quota",
      title: "Show ChatGPT quota",
      description: "Open the ChatGPT subscription quota panel",
      keywords: "openai chatgpt quota rate limit subscription",
      group: "Session",
      section: "session",
      slash: { name: "quota" },
      run: () => openQuotaPanel(),
    })
    ctx.add(ComposerPill, {
      id: "quota",
      order: 20,
      show: (_input: ComposerPillProps): ComposerPillView | undefined => {
        const current = snapshot()
        const usageWindow = selectPillWindow(current?.usage)
        if (usageWindow) {
          const error = errorText(current, failure())
          return {
            label: `GPT ${percentText(usageWindow.percentRemaining)} ${compactWindowKey(usageWindow.key)}`,
            icon: "window-analytics",
            tone: error ? "warning" : quotaTone(usageWindow),
            title: `${usageWindow.label}: ${percentText(usageWindow.percentRemaining)} remaining`,
          }
        }
        if (!current) return { label: "GPT …", icon: "window-analytics", title: "Checking ChatGPT quota" }
        if (current.auth.state === "unsupported") {
          return { label: "GPT n/a", icon: "window-analytics", tone: "warning", title: authText(current) }
        }
        if (current.auth.state === "missing" || current.auth.state === "api-key") {
          return { label: "GPT login", icon: "window-analytics", tone: "warning", title: authText(current) }
        }
        return { label: "GPT err", icon: "window-analytics", tone: "danger", title: errorText(current, failure()) ?? authText(current) }
      },
      menu: (input: ComposerPillMenuProps) => <PopoverContent close={() => input.close()} session={input.session} />,
    })

    const timer = setInterval(() => {
      setNow(Date.now())
      void loadSnapshot()
    }, 5_000)
    let stopEvents: (() => void) | undefined
    try {
      stopEvents = rpc.events.on(
        "changed",
        (event) => {
          if (isSnapshotOutput(event.data)) setSnapshot(event.data.snapshot)
        },
        { signal: ctx.signal },
      )
    } catch {
      stopEvents = undefined
    }

    void loadSnapshot()
    onCleanup(() => {
      clearInterval(timer)
      stopEvents?.()
    })
  },
})
