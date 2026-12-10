import { test } from "node:test"
import assert from "node:assert/strict"
import { serialized, sameResult, describeImage } from "./utils.js"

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

test("sameResult compares images by hash when both jobs have one", () => {
  const info = (hash: string) => ({ hash, width: 1, height: 1, bytes: 1 })
  const result = { title: "T", image: "https://cdn/x" }
  assert.equal(sameResult({ result, imageInfo: info("a") }, { result, imageInfo: info("a") }), true)
  assert.equal(sameResult({ result, imageInfo: info("a") }, { result, imageInfo: info("b") }), false)
  assert.equal(sameResult({ result, imageInfo: info("a") }, { result }), true)
})

test("describeImage reads dimensions from a data URL and hashes the bytes", () => {
  // 1x1 transparent PNG
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
  const info = describeImage(png)!
  assert.deepEqual([info.width, info.height, info.bytes, info.hash.length], [1, 1, 70, 16])
  assert.equal(describeImage(Buffer.from(png.split(",")[1], "base64"))!.hash, info.hash)
  assert.equal(describeImage("data:text/plain;base64,aGk=")!.width, null)
  assert.equal(describeImage(null), null)
})
