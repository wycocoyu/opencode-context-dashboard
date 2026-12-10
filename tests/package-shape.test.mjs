import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? files(path) : [path]
  })
}

test("server runtime stays self-contained and package exports resolve inside dist", () => {
  const serverFiles = files(new URL("../dist/server", import.meta.url).pathname).filter((path) => path.endsWith(".js"))
  assert.ok(serverFiles.length > 0)
  for (const path of serverFiles) {
    assert.doesNotMatch(readFileSync(path, "utf8"), /from ["']@opencode\/plugin/)
  }

  const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))
  assert.equal(packageJson.dependencies, undefined)
  for (const target of Object.values(packageJson.exports)) {
    assert.equal(typeof target, "string")
    assert.ok(target.startsWith("./dist/"), target)
  }
})
