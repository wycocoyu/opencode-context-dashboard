import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const require = createRequire(import.meta.url)

function hostModules() {
  const tokens = {
    Command: { kind: "registry", id: "command" },
    ComposerPill: { kind: "registry", id: "composer-pill" },
    MenuItem: { kind: "registry", id: "menu-item" },
    Panel: { kind: "registry", id: "panel" },
    Style: { kind: "registry", id: "style" },
  }
  const cleanups = []
  const solid = {
    createSignal: (initial) => {
      let value = initial
      return [() => value, (next) => {
        value = typeof next === "function" ? next(value) : next
      }]
    },
    createMemo: (compute) => compute,
    createEffect: (effect) => effect(),
    onCleanup: (cleanup) => cleanups.push(cleanup),
    Show: () => null,
    For: () => null,
  }
  return {
    tokens,
    cleanups,
    solid,
    solidWeb: {
      template: () => () => ({ nodeType: 1 }),
      insert: () => {},
      createComponent: (component) => (typeof component === "function" ? component() : null),
      spread: (props) => props,
      delegateEvents: () => {},
      effect: () => {},
      memo: (value) => value,
      setAttribute: () => {},
      setStyleProperty: () => {},
      className: () => {},
    },
    gui: {
      ...tokens,
      Plugin: { define: (definition) => definition },
    },
    rpc: {
      Rpc: { define: (definition) => definition },
    },
  }
}

test("desktop GUI bundle keeps host modules external and registers its four surfaces", async () => {
  const bundlePath = new URL("../dist/gui-experimental.cjs", import.meta.url)
  const source = readFileSync(bundlePath, "utf8")
  assert.match(source, /require\("solid-js"\)/)
  assert.match(source, /require\("solid-js\/web"\)/)
  assert.match(source, /require\("@opencode\/plugin\/gui"\)/)
  assert.doesNotMatch(source, /require\("@opencode\/plugin\/rpc"\)/)
  assert.doesNotMatch(source, /require\("node:/)
  assert.doesNotMatch(source, /import\(/)

  const host = hostModules()
  const Module = require("node:module")
  const originalLoad = Module._load
  Module._load = function load(request, parent, isMain) {
    if (request === "@opencode/plugin/gui") return host.gui
    if (request === "@opencode/plugin/rpc") return host.rpc
    if (request === "solid-js") return host.solid
    if (request === "solid-js/web") return host.solidWeb
    return originalLoad.call(this, request, parent, isMain)
  }

  const snapshot = {
    version: 1,
    revision: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    auth: { state: "configured", integrationID: "openai", methodID: "chatgpt-browser" },
    usage: {
      planLabel: "OpenAI Pro Lite",
      windows: [
        {
          key: "weekly",
          label: "Weekly",
          percentUsed: 14,
          percentRemaining: 86,
          durationSeconds: 604800,
          resetAt: "2026-01-08T00:00:00.000Z",
        },
      ],
      modelUsage: {},
    },
  }
  const additions = []
  let sideOpen = false
  const metrics = {
    version: 1,
    revision: 1,
    updatedAt: 1,
    totals: {
      sessions: 0,
      runningSessions: 0,
      subagents: 0,
      steps: 0,
      compactions: 0,
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 },
    },
    sessions: [],
    requests: [],
    compactions: [],
    models: [],
  }
  const rpcClient = {
    snapshot: async () => ({ snapshot }),
    metrics: async () => ({ metrics }),
    refresh: async () => ({ snapshot }),
    contextPolicy: async () => ({ policy: { version: 1, strategy: "inherit", updatedAt: 1, auth: { state: "configured", methodID: "chatgpt-browser", chatgpt: true }, models: [] } }),
    setContextPolicy: async () => ({ policy: { version: 1, strategy: "inherit", updatedAt: 1, auth: { state: "configured", methodID: "chatgpt-browser", chatgpt: true }, models: [] } }),
    events: { on: () => () => {} },
  }
  const ctx = {
    signal: new AbortController().signal,
    client: { rpc: (definition) => {
      assert.equal(definition.id, "opencode-context-dashboard")
      return rpcClient
    } },
    sessions: { current: () => undefined },
    router: { path: () => "", routing: () => false },
    layout: { open: () => {}, side: { opened: () => sideOpen } },
    add: (token, item) => {
      additions.push({ token, item })
      return () => {}
    },
    ui: {},
    t: (key) => ({
      "dash.title": "Context dashboard",
      "dash.context": "Context",
      "menu.dashboard": "Context dashboard",
      "command.context.title": "Show context dashboard",
      "command.quota.title": "Show ChatGPT quota",
    })[key] ?? key,
  }

  let definition
  try {
    definition = require(fileURLToPath(bundlePath)).default
  } finally {
    Module._load = originalLoad
  }
  assert.equal(typeof definition.setup, "function")

  definition.setup(ctx)
  await new Promise((resolve) => setTimeout(resolve, 10))

  const byToken = (token) => additions.filter((entry) => entry.token === token).map((entry) => entry.item)
  const [style] = byToken(host.tokens.Style)
  assert.equal(byToken(host.tokens.Style).length, 1)
  assert.ok(style.includes("@media (min-width: 1024px) and (hover: hover)"))
  assert.ok(style.includes('html:not([data-ocd-side-panel="open"]):not([data-timeline-width="focused"])'))
  assert.ok(source.includes('setAttribute("data-ocd-side-panel"'))
  assert.ok(source.includes('removeAttribute("data-ocd-side-panel"'))
  assert.ok(style.includes('[data-component="session-composer-dock"]:not(:has([data-component="session-activity-chips"]))'))
  assert.ok(style.includes(':not(:has([data-component="session-todo-pill"]))'))
  assert.ok(style.includes(':not(:has([data-action="composer-alternate-delivery"]))'))
  assert.ok(style.includes(':not(:has([data-action="composer-exit-shell"]))'))
  assert.ok(style.includes('[data-component="session-composer-lane"]'))
  assert.ok(style.includes("padding-inline-end: 51px !important;"))
  assert.ok(style.includes("padding-inline: 5px !important;"))
  assert.ok(style.includes("margin-inline-end: 280px !important;"))
  assert.equal(byToken(host.tokens.Panel).length, 1)
  assert.equal(byToken(host.tokens.MenuItem).length, 1)
  assert.equal(byToken(host.tokens.Command).length, 2)
  assert.equal(byToken(host.tokens.ComposerPill).length, 4)

  const [panelRegistration] = byToken(host.tokens.Panel)
  const panel = typeof panelRegistration === "function" ? panelRegistration() : panelRegistration
  assert.deepEqual(panel.list({ open: [] }), [])
  assert.deepEqual(panel.list({ open: ["context-dashboard"] }), [{ id: "context-dashboard", title: "Context dashboard" }])

  const pills = byToken(host.tokens.ComposerPill)
  const byID = Object.fromEntries(pills.map((pill) => [pill.id, pill]))
  const quotaView = byID.quota.show({})
  assert.equal(quotaView.label, "GPT 86% 7d")
  assert.equal(quotaView.tone, "success")
  assert.equal(quotaView.icon, "window-analytics")
  assert.equal(byID.context.show({}).label, "CTX —")
  assert.equal(byID.speed.show({}).label, "OUT —")
  assert.equal(byID.cache.show({}).label, "HIT —")
  sideOpen = true
  assert.equal(byID.quota.show({}).label, "86% 7d")
  assert.equal(byID.context.show({}).label, "CTX —")
  assert.equal(byID.speed.show({}).label, "OUT —")
  assert.equal(byID.cache.show({}).label, "HIT —")
  for (const cleanup of host.cleanups) cleanup()
})
