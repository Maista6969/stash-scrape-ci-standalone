import { test } from "node:test"
import assert from "node:assert/strict"
import { serialized, sameResult } from "./utils.js"

test("serialized runs calls one at a time, even after a failure", async () => {
  const order: string[] = []
  const job = (name: string, ms: number, fail = false) => serialized(async () => {
    order.push(`${name} start`)
    await new Promise(r => setTimeout(r, ms))
    order.push(`${name} end`)
    if (fail) throw new Error(name)
  })
  await Promise.allSettled([job("a", 20, true), job("b", 5), job("c", 1)])
  assert.deepEqual(order, ["a start", "a end", "b start", "b end", "c start", "c end"])
})

test("sameResult ignores key order, null fields and the per-job image URL", () => {
  const a = { result: { title: "T", code: null, tags: [{ name: "x" }], image: "https://cdn/a.jpg" } }
  const b = { result: { tags: [{ name: "x" }], image: "https://cdn/b.jpg", title: "T" } }
  assert.equal(sameResult(a, b), true)
  assert.equal(sameResult(a, { result: { ...b.result, tags: [{ name: "y" }] } }), false)
  assert.equal(sameResult({ error: "timeout" }, { error: "timeout" }), true)
  assert.equal(sameResult({ error: "timeout" }, { error: "EOF" }), false)
  // a lost image is a change even without hashes
  assert.equal(sameResult(a, { result: { ...b.result, image: null } }), false)
})

