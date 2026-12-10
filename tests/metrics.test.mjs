import test from "node:test"
import assert from "node:assert/strict"
import { estimateContextComposition } from "../dist/server/context-estimate.js"
import { createMetricsStore } from "../dist/server/metrics-store.js"
import { cacheHitRate, familySessionIDs, latestRequestForSessions, totalTokens } from "../dist/server/shared/metrics.js"

function memoryStorage() {
  const values = new Map()
  return {
    values,
    async get(key) {
      return values.get(key)
    },
    async set(key, value) {
      values.set(key, structuredClone(value))
    },
  }
}

function usage(input, output, reasoning = 0, cacheRead = 0, cacheWrite = 0) {
  return { input, output, reasoning, cache: { read: cacheRead, write: cacheWrite } }
}

function contextInput(sessionID = "ses_root") {
  return {
    sessionID,
    agent: "build",
    model: { providerID: "openai", id: "gpt-test", variant: "high" },
    system: [{ text: "system instructions", metadata: { experimental: { instructions: [{ key: "AGENTS.md" }] } } }],
    tools: {
      read: { description: "Read a file", input: { type: "object", properties: { path: { type: "string" } } } },
    },
    messages: [
      { role: "user", content: [{ type: "text", text: "please inspect this secret user prompt" }] },
      { role: "assistant", content: [
        { type: "text", text: "assistant secret reply" },
        { type: "reasoning", text: "reasoning secret" },
        { type: "tool-call", name: "read", input: { path: "secret-file.ts" } },
      ] },
      { role: "tool", content: [{ type: "tool-result", name: "read", result: "secret tool result" }] },
    ],
  }
}

test("estimateContextComposition splits request categories without retaining message text", () => {
  const estimate = estimateContextComposition(contextInput(), { at: 1000, kind: "primary" })
  assert.equal(estimate.kind, "primary")
  assert.equal(estimate.agent, "build")
  assert.equal(estimate.model.id, "gpt-test")
  assert.ok(estimate.byCategory.system > 0)
  assert.ok(estimate.byCategory.tools > 0)
  assert.ok(estimate.byCategory.user > 0)
  assert.ok(estimate.byCategory.assistant > 0)
  assert.ok(estimate.byCategory.reasoning > 0)
  assert.ok(estimate.byCategory.toolCalls > 0)
  assert.ok(estimate.byCategory.toolResults > 0)
  assert.equal(estimate.total, Object.values(estimate.byCategory).reduce((sum, value) => sum + value, 0))

  const serialized = JSON.stringify(estimate)
  assert.equal(serialized.includes("secret user prompt"), false)
  assert.equal(serialized.includes("assistant secret reply"), false)
  assert.equal(serialized.includes("reasoning secret"), false)
  assert.equal(serialized.includes("secret tool result"), false)
  assert.equal(serialized.includes("secret-file.ts"), false)
})

test("metrics store derives throughput, TTFT, cache hit, session and model aggregates from step events", async () => {
  let clock = 10_000
  const published = []
  const store = createMetricsStore({ now: () => clock, onSnapshot: (snapshot) => published.push(snapshot) })

  await store.handleEvent({ id: "e1", type: "session.created", created: clock, data: { sessionID: "ses_root", agent: "build", model: { providerID: "openai", id: "gpt-test", variant: "high" } } })
  clock = 10_100
  await store.handleEvent({ id: "e2", type: "session.step.started", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_1", agent: "build", model: { providerID: "openai", id: "gpt-test", variant: "high" }, started: clock } })
  clock = 10_600
  await store.handleEvent({ id: "e3", type: "session.step.first-token", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_1" } })
  clock = 11_600
  await store.handleEvent({ id: "e4", type: "session.step.streamed", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_1" } })
  clock = 12_100
  await store.handleEvent({ id: "e5", type: "session.step.ended", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_1", finish: "stop", cost: 0.01, tokens: usage(100, 40, 10, 200, 20) } })

  const snapshot = store.snapshot()
  const [request] = snapshot.requests
  assert.equal(request.durationMs, 2000)
  assert.equal(request.ttftMs, 500)
  assert.equal(request.inputTps, 640)
  assert.equal(request.endToEndTps, 25)
  assert.equal(request.decodeTps, 50)
  assert.equal(request.cacheHitRate, 200 / 320)
  assert.equal(request.tokens.cacheWrite, 20)

  const [session] = snapshot.sessions
  assert.equal(session.steps, 1)
  assert.equal(session.status, "running")
  assert.equal(session.totals.input, 100)
  assert.equal(session.cost, 0.01)
  assert.equal(snapshot.totals.steps, 1)
  assert.equal(snapshot.totals.cacheHitRate, 200 / 320)
  assert.equal(snapshot.models[0].key, "openai/gpt-test:high")
  assert.equal(snapshot.models[0].tokens.output, 40)
  assert.ok(published.length >= 3)

  await store.handleEvent({ id: "e6", type: "session.step.ended", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_1", finish: "stop", cost: 0.01, tokens: usage(100, 40, 10, 200, 20) } })
  assert.equal(store.snapshot().totals.steps, 1)
})

test("usage updates remain authoritative regardless of step event ordering", async () => {
  let clock = 20_000
  const store = createMetricsStore({ now: () => clock })
  await store.handleEvent({ id: "u1", type: "session.usage.updated", created: clock, data: { sessionID: "ses_root", cost: 0.2, tokens: usage(500, 100, 20, 1000, 40) } })
  assert.equal(store.snapshot().sessions[0].totals.input, 500)
  assert.equal(store.snapshot().sessions[0].cost, 0.2)

  clock = 20_100
  await store.handleEvent({ id: "s1", type: "session.step.started", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_2", started: clock } })
  clock = 21_100
  await store.handleEvent({ id: "u2", type: "session.usage.updated", created: clock, data: { sessionID: "ses_root", cost: 0.21, tokens: usage(550, 110, 20, 1100, 40) } })
  await store.handleEvent({ id: "s2", type: "session.step.ended", created: clock, data: { sessionID: "ses_root", assistantMessageID: "msg_2", finish: "stop", cost: 0.01, tokens: usage(50, 10, 0, 100, 0) } })
  const session = store.snapshot().sessions[0]
  assert.equal(session.totals.input, 550)
  assert.equal(session.totals.output, 110)
  assert.equal(session.totals.cacheRead, 1100)
  assert.ok(Math.abs(session.cost - 0.21) < 1e-9)
})

test("compaction metrics keep duration and the pre-compaction estimate without message content", async () => {
  let clock = 30_000
  const storage = memoryStorage()
  const store = createMetricsStore({ now: () => clock, storage })
  store.captureContext(contextInput(), "compaction")
  clock = 30_100
  await store.handleEvent({ id: "c1", type: "session.compaction.started", created: clock, data: { sessionID: "ses_root", reason: "manual" } })
  clock = 31_000
  await store.handleEvent({ id: "c2", type: "session.compaction.ended", created: clock, data: { sessionID: "ses_root", reason: "manual", cost: 0.03, tokens: usage(200, 30, 0, 0, 0) } })

  const snapshot = store.snapshot()
  const [compaction] = snapshot.compactions
  assert.equal(compaction.durationMs, 900)
  assert.equal(compaction.reason, "manual")
  assert.equal(compaction.status, "completed")
  assert.ok(compaction.preContextTotal > 0)
  assert.equal(snapshot.sessions[0].compactionCount, 1)
  const serialized = JSON.stringify(storage.values.get("context-metrics"))
  assert.equal(serialized.includes("secret user prompt"), false)
  assert.equal(serialized.includes("secret tool result"), false)
})

test("metrics snapshots reload and family helpers select descendant requests", async () => {
  let clock = 40_000
  const storage = memoryStorage()
  const first = createMetricsStore({ now: () => clock, storage })
  await first.handleEvent({ id: "e1", type: "session.created", created: clock, data: { sessionID: "ses_root" } })
  await first.handleEvent({ id: "e2", type: "session.created", created: clock, data: { sessionID: "ses_child", parentID: "ses_root", agent: "explore" } })
  clock = 40_100
  await first.handleEvent({ id: "e3", type: "session.step.started", created: clock, data: { sessionID: "ses_child", assistantMessageID: "msg_child", started: clock } })
  clock = 41_100
  await first.handleEvent({ id: "e4", type: "session.step.ended", created: clock, data: { sessionID: "ses_child", assistantMessageID: "msg_child", finish: "stop", cost: 0, tokens: usage(10, 5, 0, 90, 0) } })

  const second = createMetricsStore({ now: () => clock, storage })
  await second.load()
  const snapshot = second.snapshot()
  assert.equal(snapshot.revision, first.snapshot().revision)
  assert.equal(snapshot.sessions.length, 2)
  assert.deepEqual(familySessionIDs(snapshot, "ses_root"), ["ses_root", "ses_child"])
  const latest = latestRequestForSessions(snapshot.requests, familySessionIDs(snapshot, "ses_root"))
  assert.equal(latest.sessionID, "ses_child")
  assert.equal(totalTokens(latest.tokens), 105)
  assert.equal(cacheHitRate(latest.tokens), 0.9)
})


test("event-derived totals keep accumulating after a metrics reload", async () => {
  let clock = 45_000
  const storage = memoryStorage()
  const first = createMetricsStore({ now: () => clock, storage })
  await first.handleEvent({ id: "r1", type: "session.step.started", created: clock, data: { sessionID: "ses_events", assistantMessageID: "msg_before_reload", started: clock } })
  clock = 45_500
  await first.handleEvent({ id: "r2", type: "session.step.ended", created: clock, data: { sessionID: "ses_events", assistantMessageID: "msg_before_reload", finish: "stop", cost: 0.01, tokens: usage(100, 20, 0, 0, 0) } })
  assert.equal(first.snapshot().sessions[0].totalsSource, "events")

  const second = createMetricsStore({ now: () => clock, storage })
  await second.load()
  clock = 46_000
  await second.handleEvent({ id: "r3", type: "session.step.started", created: clock, data: { sessionID: "ses_events", assistantMessageID: "msg_after_reload", started: clock } })
  clock = 46_500
  await second.handleEvent({ id: "r4", type: "session.step.ended", created: clock, data: { sessionID: "ses_events", assistantMessageID: "msg_after_reload", finish: "stop", cost: 0.01, tokens: usage(50, 10, 0, 0, 0) } })

  const session = second.snapshot().sessions[0]
  assert.equal(session.totals.input, 150)
  assert.equal(session.totals.output, 30)
  assert.ok(Math.abs(session.cost - 0.02) < 1e-9)
})


test("usage-authoritative totals do not double count step events after a metrics reload", async () => {
  let clock = 47_000
  const storage = memoryStorage()
  const first = createMetricsStore({ now: () => clock, storage })
  await first.handleEvent({ id: "a1", type: "session.usage.updated", created: clock, data: { sessionID: "ses_authoritative", cost: 0.2, tokens: usage(500, 100, 0, 0, 0) } })
  assert.equal(first.snapshot().sessions[0].totalsSource, "usage")

  const second = createMetricsStore({ now: () => clock, storage })
  await second.load()
  clock = 47_100
  await second.handleEvent({ id: "a2", type: "session.step.started", created: clock, data: { sessionID: "ses_authoritative", assistantMessageID: "msg_authoritative", started: clock } })
  clock = 47_600
  await second.handleEvent({ id: "a3", type: "session.step.ended", created: clock, data: { sessionID: "ses_authoritative", assistantMessageID: "msg_authoritative", finish: "stop", cost: 0.01, tokens: usage(50, 10, 0, 0, 0) } })

  const session = second.snapshot().sessions[0]
  assert.equal(session.totals.input, 500)
  assert.equal(session.cost, 0.2)
})


test("short buffered completions do not produce misleading decode speeds", async () => {
  let clock = 20_000
  const store = createMetricsStore({ now: () => clock })
  await store.handleEvent({ id: "s1", type: "session.step.started", created: clock, data: { sessionID: "ses_short", assistantMessageID: "msg_short", started: clock } })
  clock = 22_400
  await store.handleEvent({ id: "s2", type: "session.step.first-token", created: clock, data: { sessionID: "ses_short", assistantMessageID: "msg_short" } })
  clock = 22_474
  await store.handleEvent({ id: "s3", type: "session.step.streamed", created: clock, data: { sessionID: "ses_short", assistantMessageID: "msg_short" } })
  await store.handleEvent({ id: "s4", type: "session.step.ended", created: clock, data: { sessionID: "ses_short", assistantMessageID: "msg_short", finish: "stop", tokens: usage(100, 5, 0, 0, 0) } })

  const [request] = store.snapshot().requests
  assert.equal(request.decodeTps, undefined)
  assert.equal(request.endToEndTps, 5 / 2.474)
})


test("decode speed uses the provider stream boundary rather than tool settlement", async () => {
  let clock = 50_000
  const store = createMetricsStore({ now: () => clock })
  await store.handleEvent({ id: "t1", type: "session.step.started", created: clock, data: { sessionID: "ses_tool", assistantMessageID: "msg_tool", started: clock } })
  clock = 50_500
  await store.handleEvent({ id: "t2", type: "session.step.first-token", created: clock, data: { sessionID: "ses_tool", assistantMessageID: "msg_tool" } })
  clock = 51_500
  await store.handleEvent({ id: "t3", type: "session.step.streamed", created: clock, data: { sessionID: "ses_tool", assistantMessageID: "msg_tool" } })
  clock = 61_500
  await store.handleEvent({ id: "t4", type: "session.step.ended", created: clock, data: { sessionID: "ses_tool", assistantMessageID: "msg_tool", finish: "tool-calls", tokens: usage(100, 100, 0, 0, 0) } })

  const [request] = store.snapshot().requests
  assert.equal(request.durationMs, 11_500)
  assert.equal(request.decodeTps, 100)
  assert.equal(request.endToEndTps, 100 / 11.5)
})


test("snapshot listener failures do not stop later metrics events", async () => {
  let calls = 0
  const store = createMetricsStore({
    now: () => 60_000,
    onSnapshot: () => {
      calls += 1
      if (calls === 1) throw new Error("listener boom")
    },
  })
  const warn = console.warn
  console.warn = () => {}
  try {
    await store.handleEvent({ id: "l1", type: "session.created", created: 60_000, data: { sessionID: "ses_listener" } })
    await store.handleEvent({ id: "l2", type: "session.idle", created: 60_100, data: { sessionID: "ses_listener" } })
  } finally {
    console.warn = warn
  }
  assert.equal(calls, 2)
  assert.equal(store.snapshot().sessions[0].status, "idle")
})


test("steps first observed after start omit end-to-end timing instead of inventing it", async () => {
  let clock = 30_000
  const store = createMetricsStore({ now: () => clock })
  await store.handleEvent({ id: "m1", type: "session.step.first-token", created: clock, data: { sessionID: "ses_mid", assistantMessageID: "msg_mid" } })
  clock = 31_500
  await store.handleEvent({ id: "m2", type: "session.step.ended", created: clock, data: { sessionID: "ses_mid", assistantMessageID: "msg_mid", finish: "stop", tokens: usage(100, 40, 0, 0, 0) } })

  const [request] = store.snapshot().requests
  assert.equal(request.startedAt, undefined)
  assert.equal(request.durationMs, undefined)
  assert.equal(request.ttftMs, undefined)
  assert.equal(request.inputTps, undefined)
  assert.equal(request.endToEndTps, undefined)
  assert.equal(request.decodeTps, undefined)
})
