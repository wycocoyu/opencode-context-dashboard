import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

function catalogKeys(path) {
  const source = readFileSync(path, "utf8")
  return new Set([...source.matchAll(/"((?:dash|quota|pill|category|bucket|command|menu|policy)\.[^"]+)"\s*:/g)].map((match) => match[1]))
}

function sourceKeys(path) {
  const source = readFileSync(path, "utf8")
  return new Set([...source.matchAll(/(?:^|[^\w$])t\("([^"]+)"/g)].map((match) => match[1]))
}

test("English and Chinese catalogs cover the same dashboard keys", () => {
  const en = catalogKeys("gui/i18n/en.ts")
  const zh = catalogKeys("gui/i18n/zh.ts")
  assert.deepEqual([...zh].filter((key) => !en.has(key)).sort(), [])
  assert.deepEqual([...en].filter((key) => !zh.has(key)).sort(), [])
})

test("every static translation key used by the GUI is catalogued", () => {
  const en = catalogKeys("gui/i18n/en.ts")
  const used = new Set()
  for (const file of ["gui/index.tsx", "gui/metrics.tsx", "gui/quota.tsx", "gui/policy.tsx"]) {
    for (const key of sourceKeys(file)) used.add(key)
  }
  assert.deepEqual([...used].filter((key) => !en.has(key)).sort(), [])
})
