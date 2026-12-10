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
  const rpcClient = {
    snapshot: async () => ({ snapshot }),
    refresh: async () => ({ snapshot }),
    events: { on: () => () => {} },
  }
  const ctx = {
    signal: new AbortController().signal,
    client: { rpc: (definition) => {
      assert.equal(definition.id, "opencode-context-dashboard")
      return rpcClient
    } },
    sessions: { current: () => undefined },
    layout: { open: () => {} },
    add: (token, item) => {
      additions.push({ token, item })
      return () => {}
    },
    ui: {},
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
  assert.equal(byToken(host.tokens.Style).length, 1)
  assert.equal(byToken(host.tokens.Panel).length, 1)
  assert.equal(byToken(host.tokens.MenuItem).length, 1)
  assert.equal(byToken(host.tokens.Command).length, 1)
  assert.equal(byToken(host.tokens.ComposerPill).length, 1)

  const [panel] = byToken(host.tokens.Panel)
  assert.deepEqual(panel.list({ open: [] }), [])
  assert.deepEqual(panel.list({ open: ["quota"] }), [{ id: "quota", title: "ChatGPT quota" }])

  const [pill] = byToken(host.tokens.ComposerPill)
  const view = pill.show({})
  assert.equal(view.label, "GPT 86% 7d")
  assert.equal(view.tone, "success")
  assert.equal(view.icon, "window-analytics")
  for (const cleanup of host.cleanups) cleanup()
})
