import test from "node:test"
import assert from "node:assert/strict"
import { contextPolicyTarget, subscriptionInputCap } from "../dist/server/context-policy.js"
import { createContextPolicyStore } from "../dist/server/context-policy-store.js"

function model(id, family, input = 922000, context = 1050000) {
  return {
    id,
    providerID: "openai",
    name: id,
    type: "chat",
    family,
    limit: { context, input, output: 128000 },
  }
}

test("ChatGPT subscription caps follow version and Astra family rules", () => {
  assert.equal(subscriptionInputCap(model("gpt-6.2-astra-fast", "gpt-astra")), 272000)
  assert.equal(subscriptionInputCap(model("gpt-7-astra", "gpt-astra")), 272000)
  assert.equal(subscriptionInputCap(model("gpt-6.2-sol", "gpt-sol")), 500000)
  assert.equal(subscriptionInputCap(model("gpt-6.1-terra", "gpt-terra")), 500000)
  assert.equal(subscriptionInputCap(model("gpt-6-sol", "gpt-sol")), 272000)
  assert.equal(subscriptionInputCap(model("gpt-5.6-luna", "gpt-luna")), 272000)
  assert.equal(subscriptionInputCap({ ...model("custom-fast", "gpt"), modelID: "gpt-6.2-astra" }), 272000)
  assert.equal(subscriptionInputCap({ ...model("custom-sol", "gpt"), modelID: "gpt-6.1-sol" }), 500000)
})

test("context policy targets map input caps to total context windows", () => {
  const astra = model("gpt-6.2-astra-fast", "gpt-astra", 272000, 400000)
  const source = model("gpt-6.2-astra-fast", "gpt-astra").limit
  assert.deepEqual(contextPolicyTarget(astra, "subscription", source), {
    input: 272000,
    context: 400000,
    output: 128000,
    capInput: 272000,
    familyCapInput: 272000,
  })
  assert.deepEqual(contextPolicyTarget(astra, "extended", source), {
    input: 500000,
    context: 628000,
    output: 128000,
    capInput: 500000,
    familyCapInput: 272000,
  })
  assert.deepEqual(contextPolicyTarget(astra, "maximum", source), {
    input: 922000,
    context: 1050000,
    output: 128000,
    capInput: 922000,
    familyCapInput: 272000,
  })
  assert.equal(contextPolicyTarget(astra, "inherit", source), undefined)
})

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

function editorWith(rows) {
  const models = rows.map((row) => structuredClone(row))
  const source = new Map(rows.map((row) => [row.id, { limit: structuredClone(model(row.id, row.family).limit) }]))
  return {
    models,
    editor: {
      list: () => models,
      update: (providerID, modelID, update) => {
        const item = models.find((row) => row.providerID === providerID && row.id === modelID)
        assert.ok(item, `missing ${providerID}/${modelID}`)
        update(item)
      },
      provider: {
        get: (providerID) => providerID === "openai" ? { models: source } : undefined,
      },
    },
  }
}

test("context policy store applies a persisted strategy only for ChatGPT sign-in methods", async () => {
  const storage = memoryStorage()
  const reloads = []
  const login = {
    state: "oauth",
    integrationID: "openai",
    label: "ChatGPT",
    methodID: "chatgpt-browser",
    accessToken: "secret",
  }
  const store = createContextPolicyStore({
    storage,
    resolveLogin: async () => login,
    reloadModels: async () => reloads.push(Date.now()),
    now: () => 1000,
  })
  await store.load()
  await store.setStrategy("extended")
  assert.equal(reloads.length, 1)

  const rows = [
    model("gpt-6.2-astra-fast", "gpt-astra", 272000, 400000),
    model("gpt-6.2-sol", "gpt-sol", 500000, 628000),
  ]
  const { editor, models } = editorWith(rows)
  store.apply(editor)
  assert.equal(models[0].limit.input, 500000)
  assert.equal(models[0].limit.context, 628000)
  assert.equal(models[1].limit.input, 500000)
  assert.equal(store.snapshot().models.length, 2)

  const tokenSharing = createContextPolicyStore({
    storage,
    resolveLogin: async () => ({ state: "unsupported", integrationID: "openai", label: "ChatGPT", methodID: "chatgpt-token-sharing" }),
    reloadModels: async () => {},
    now: () => 1000,
  })
  await tokenSharing.load()
  const shared = editorWith(rows)
  tokenSharing.apply(shared.editor)
  assert.equal(shared.models[0].limit.input, 500000)

  const second = createContextPolicyStore({
    storage,
    resolveLogin: async () => ({ state: "api-key", integrationID: "openai", label: "API key" }),
    reloadModels: async () => {},
    now: () => 1000,
  })
  await second.load()
  const untouched = editorWith(rows)
  second.apply(untouched.editor)
  assert.equal(untouched.models[0].limit.input, 272000)
  assert.equal(second.snapshot().models.length, 0)

  const unknownOauth = createContextPolicyStore({
    storage,
    resolveLogin: async () => ({ state: "oauth", integrationID: "openai", label: "OAuth", accessToken: "secret" }),
    reloadModels: async () => {},
    now: () => 1000,
  })
  await unknownOauth.load()
  const unknown = editorWith(rows)
  unknownOauth.apply(unknown.editor)
  assert.equal(unknown.models[0].limit.input, 272000)
})


test("context policy listener failure does not fail a strategy update", async () => {
  const store = createContextPolicyStore({
    resolveLogin: async () => ({
      state: "oauth",
      integrationID: "openai",
      label: "ChatGPT",
      methodID: "chatgpt-browser",
      accessToken: "secret",
    }),
    reloadModels: async () => {},
    onSnapshot: () => {
      throw new Error("listener boom")
    },
    now: () => 1000,
  })
  const warn = console.warn
  console.warn = () => {}
  try {
    await store.load()
    const snapshot = await store.setStrategy("extended")
    assert.equal(snapshot.strategy, "extended")
  } finally {
    console.warn = warn
  }
})


test("effective policy rows expose user config overrides instead of hiding them", async () => {
  const effectiveRows = []
  const store = createContextPolicyStore({
    resolveLogin: async () => ({
      state: "oauth",
      integrationID: "openai",
      label: "ChatGPT",
      methodID: "chatgpt-browser",
      accessToken: "secret",
    }),
    reloadModels: async () => {},
    listModels: async () => effectiveRows,
    now: () => 1000,
  })
  await store.load()
  await store.setStrategy("extended")

  const rows = [model("gpt-6.2-astra-fast", "gpt-astra", 272000, 400000)]
  const { editor } = editorWith(rows)
  store.apply(editor)
  effectiveRows.push(model("gpt-6.2-astra-fast", "gpt-astra", 558800, 686800))
  await store.syncEffective()

  const [row] = store.snapshot().models
  assert.equal(row.targetInput, 500000)
  assert.equal(row.input, 558800)
  assert.equal(row.context, 686800)
  assert.equal(row.overridden, true)
})
