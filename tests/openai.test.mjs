import test from "node:test"
import assert from "node:assert/strict"
import { queryChatGPTUsage } from "../dist/server/openai.js"

const credential = {
  accessToken: "secret-access-token",
  accountID: "secret-account-id",
}

function payload() {
  return {
    plan_type: "plus",
    rate_limit: {
      primary_window: { used_percent: 10, limit_window_seconds: 18000, reset_after_seconds: 3600 },
    },
  }
}

test("queryChatGPTUsage sends bearer and account headers without exposing them in results", async () => {
  const requests = []
  const result = await queryChatGPTUsage({
    credential,
    nowMs: 1_800_000_000_000,
    fetchImpl: async (url, init) => {
      requests.push({ url, init })
      return new Response(JSON.stringify(payload()), { status: 200, headers: { "content-type": "application/json" } })
    },
  })

  assert.equal(result.ok, true)
  assert.equal(requests[0].init.headers.Authorization, "Bearer secret-access-token")
  assert.equal(requests[0].init.headers["ChatGPT-Account-Id"], "secret-account-id")
  assert.equal(JSON.stringify(result).includes("secret-access-token"), false)
  assert.equal(JSON.stringify(result).includes("secret-account-id"), false)
})

test("queryChatGPTUsage preserves whitelisted HTTP status and API error code", async () => {
  const result = await queryChatGPTUsage({
    credential,
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: { code: "no_matching_rule" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
  })

  assert.equal(result.ok, false)
  assert.equal(result.status, 401)
  assert.equal(result.code, "no_matching_rule")
  assert.match(result.message, /401/)
})

test("queryChatGPTUsage redacts credential material from network errors", async () => {
  const result = await queryChatGPTUsage({
    credential,
    fetchImpl: async () => {
      throw new Error("connect failed for secret-access-token and secret-account-id")
    },
  })

  assert.equal(result.ok, false)
  assert.equal(result.message.includes("secret-access-token"), false)
  assert.equal(result.message.includes("secret-account-id"), false)
})
