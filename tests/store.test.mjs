import test from "node:test"
import assert from "node:assert/strict"
import { createQuotaStore } from "../dist/server/store.js"

const now = 1_800_000_000_000

function usage(percentRemaining = 89) {
  return {
    planLabel: "OpenAI Plus",
    windows: [
      {
        key: "hourly",
        label: "5h",
        percentUsed: 100 - percentRemaining,
        percentRemaining,
        resetAt: new Date(now + 60 * 60 * 1000).toISOString(),
      },
    ],
    modelUsage: {},
  }
}

function oauthLogin(label = "ChatGPT") {
  return {
    state: "oauth",
    integrationID: "openai",
    label,
    methodID: "oauth",
    accessToken: "secret-access-token",
    refreshToken: "secret-refresh-token",
    accountID: "secret-account-id",
  }
}

function memoryStorage() {
  const values = new Map()
  return {
    values,
    async get(key) {
      return values.get(key)
    },
    async set(key, value) {
      values.set(key, value)
    },
  }
}

test("store publishes a whitelisted successful quota snapshot and persists no tokens", async () => {
  const storage = memoryStorage()
  const seen = []
  const events = []
  const store = createQuotaStore({
    storage,
    now: () => now,
    resolveLogin: async () => oauthLogin(),
    fetchUsage: async (input) => {
      seen.push(input)
      return { ok: true, usage: usage() }
    },
    onSnapshot: (snapshot) => events.push(snapshot),
  })

  const snapshot = await store.refresh("startup")
  assert.equal(snapshot.auth.state, "configured")
  assert.equal(snapshot.auth.label, "ChatGPT")
  assert.equal(snapshot.usage.windows[0].percentRemaining, 89)
  assert.equal(snapshot.lastSuccessAt, new Date(now).toISOString())
  assert.equal(seen[0].credential.accessToken, "secret-access-token")
  assert.equal(events.length, 1)

  const serialized = JSON.stringify(snapshot) + JSON.stringify([...storage.values.values()])
  assert.equal(serialized.includes("secret-access-token"), false)
  assert.equal(serialized.includes("secret-refresh-token"), false)
  assert.equal(serialized.includes("secret-account-id"), false)
})

test("unsupported token-sharing sign-in does not call the quota endpoint", async () => {
  let calls = 0
  const store = createQuotaStore({
    now: () => now,
    resolveLogin: async () => ({
      state: "unsupported",
      integrationID: "openai",
      label: "ChatGPT",
      methodID: "chatgpt-token-sharing",
      message: "ChatGPT quota is unavailable for Sign in with ChatGPT token sharing",
    }),
    fetchUsage: async () => {
      calls += 1
      return { ok: true, usage: usage() }
    },
  })

  const snapshot = await store.refresh("startup")
  assert.equal(calls, 0)
  assert.equal(snapshot.auth.state, "unsupported")
  assert.equal(snapshot.usage, undefined)
  assert.match(snapshot.error.message, /token sharing/)
})

test("a failed refresh preserves the last successful usage snapshot", async () => {
  let succeed = true
  const store = createQuotaStore({
    now: () => now,
    resolveLogin: async () => oauthLogin(),
    fetchUsage: async () => (succeed ? { ok: true, usage: usage(76) } : { ok: false, message: "OpenAI API error 429", status: 429 }),
  })

  await store.refresh("startup")
  succeed = false
  const snapshot = await store.refresh("manual")
  assert.equal(snapshot.usage.windows[0].percentRemaining, 76)
  assert.equal(snapshot.error.status, 429)
  assert.equal(snapshot.lastSuccessAt, new Date(now).toISOString())
})

test("turn refreshes are throttled but manual refreshes are not", async () => {
  let calls = 0
  const store = createQuotaStore({
    now: () => now,
    resolveLogin: async () => oauthLogin(),
    fetchUsage: async () => {
      calls += 1
      return { ok: true, usage: usage() }
    },
  })

  await store.refresh("startup")
  await store.refreshTurn()
  assert.equal(calls, 1)
  await store.refresh("manual")
  assert.equal(calls, 2)
})

test("auth labels redact email-shaped account identifiers", async () => {
  const store = createQuotaStore({
    now: () => now,
    resolveLogin: async () => oauthLogin("person@example.com"),
    fetchUsage: async () => ({ ok: true, usage: usage() }),
  })
  const snapshot = await store.refresh("startup")
  assert.equal(snapshot.auth.label, "[redacted-email]")
  assert.equal(JSON.stringify(snapshot).includes("person@example.com"), false)
})

test("quota snapshot listener failure does not fail a successful refresh", async () => {
  const store = createQuotaStore({
    now: () => now,
    resolveLogin: async () => oauthLogin(),
    fetchUsage: async () => ({ ok: true, usage: usage(66) }),
    onSnapshot: () => {
      throw new Error("listener boom")
    },
  })
  const warn = console.warn
  console.warn = () => {}
  try {
    const snapshot = await store.refresh("startup")
    assert.equal(snapshot.usage.windows[0].percentRemaining, 66)
  } finally {
    console.warn = warn
  }
})

test("stored snapshots load only when they have the expected version and shape", async () => {
  const storage = memoryStorage()
  storage.values.set("chatgpt-quota", {
    version: 1,
    revision: 7,
    updatedAt: new Date(now).toISOString(),
    auth: { state: "configured" },
    usage: usage(50),
  })
  const store = createQuotaStore({
    storage,
    now: () => now,
    resolveLogin: async () => ({ state: "missing", message: "missing" }),
    fetchUsage: async () => ({ ok: true, usage: usage() }),
  })
  await store.load()
  assert.equal(store.snapshot().revision, 7)
  assert.equal(store.snapshot().usage.windows[0].percentRemaining, 50)
})
