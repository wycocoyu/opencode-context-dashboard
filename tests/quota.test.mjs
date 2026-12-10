import test from "node:test"
import assert from "node:assert/strict"
import {
  chatGPTAccountID,
  derivePlanLabel,
  parseChatGPTUsage,
  selectPillWindow,
} from "../dist/server/shared/quota.js"

const observedAt = Date.parse("2026-01-01T00:00:00.000Z")

function usagePayload() {
  return {
    plan_type: "plus",
    rate_limit: {
      primary_window: {
        used_percent: 11,
        limit_window_seconds: 18000,
        reset_at: (observedAt + 2 * 60 * 60 * 1000) / 1000,
      },
      secondary_window: {
        used_percent: 37,
        limit_window_seconds: 604800,
        reset_after_seconds: 3 * 24 * 60 * 60,
      },
    },
    spend_control: {
      individual_limit: {
        remaining_percent: 44,
        reset_after_seconds: 12 * 24 * 60 * 60,
      },
    },
    code_review_rate_limit: {
      primary_window: {
        used_percent: 80,
        reset_after_seconds: 60 * 60,
      },
    },
    credits: {
      has_credits: true,
      unlimited: false,
      balance: "12.50",
    },
    model_usage: {
      "gpt-5.3-codex": { available: true },
      "gpt-6-astra": { available: false, credits_would_enable: true },
    },
    email: "person@example.com",
    account_id: "acct-secret",
  }
}

test("parseChatGPTUsage whitelists windows, credits, plan and model availability", () => {
  const usage = parseChatGPTUsage(usagePayload(), observedAt)
  assert.ok(usage)
  assert.equal(usage.planType, "plus")
  assert.equal(usage.planLabel, "OpenAI Plus")
  assert.deepEqual(usage.windows.map((window) => window.key), ["hourly", "weekly", "monthly", "codeReview"])
  assert.deepEqual(usage.windows.map((window) => window.percentRemaining), [89, 63, 44, 20])
  assert.equal(usage.windows[0].durationSeconds, 18000)
  assert.equal(usage.windows[0].resetAt, new Date(observedAt + 2 * 60 * 60 * 1000).toISOString())
  assert.equal(usage.windows[0].startedAt, new Date(observedAt - 3 * 60 * 60 * 1000).toISOString())
  assert.equal(usage.windows[1].resetAt, new Date(observedAt + 3 * 24 * 60 * 60 * 1000).toISOString())
  assert.equal(usage.credits.balance, "12.50")
  assert.equal(usage.modelUsage["gpt-5.3-codex"].available, true)
  assert.equal(usage.modelUsage["gpt-6-astra"].creditsWouldEnable, true)
  assert.equal("email" in usage, false)
  assert.equal("account_id" in usage, false)
})

test("parseChatGPTUsage rejects payloads without any whitelisted quota data", () => {
  assert.equal(parseChatGPTUsage({ plan_type: "plus" }, observedAt), undefined)
  assert.equal(parseChatGPTUsage(null, observedAt), undefined)
})

test("conflicting duplicate rate-limit windows are dropped instead of guessing", () => {
  const reset = (observedAt + 60 * 60 * 1000) / 1000
  const usage = parseChatGPTUsage(
    {
      rate_limit: {
        primary_window: { used_percent: 10, limit_window_seconds: 18000, reset_at: reset },
        secondary_window: { used_percent: 40, limit_window_seconds: 18000, reset_at: reset },
      },
    },
    observedAt,
  )
  assert.equal(usage, undefined)
})

test("selectPillWindow chooses the tightest subscription window before code review", () => {
  const usage = parseChatGPTUsage(usagePayload(), observedAt)
  assert.equal(selectPillWindow(usage)?.key, "monthly")

  const reviewOnly = parseChatGPTUsage(
    { code_review_rate_limit: { primary_window: { used_percent: 80, reset_after_seconds: 3600 } } },
    observedAt,
  )
  assert.equal(selectPillWindow(reviewOnly)?.key, "codeReview")
})

test("plan labels cover common ChatGPT subscription tiers", () => {
  assert.equal(derivePlanLabel("pro"), "OpenAI Pro")
  assert.equal(derivePlanLabel("prolite"), "OpenAI Pro Lite")
  assert.equal(derivePlanLabel("business"), "OpenAI Business")
  assert.equal(derivePlanLabel(undefined), "OpenAI")
})

test("chatGPTAccountID prefers the JWT account claim and falls back to metadata", () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const token = `${encode({ alg: "none" })}.${encode({ "https://api.openai.com/auth": { chatgpt_account_id: "acct-jwt" } })}.sig`
  assert.equal(chatGPTAccountID(token, {}), "acct-jwt")
  assert.equal(chatGPTAccountID("not-a-jwt", { accountId: "acct-metadata" }), "acct-metadata")
  assert.equal(chatGPTAccountID("not-a-jwt", {}), undefined)
})
