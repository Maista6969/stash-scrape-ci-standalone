// One-off script: records imageInfo for scrapes stored before it existed, so the scene history
// can compare their images. Idempotent; run inside the scrape_ci container:
// `docker compose exec scrape_ci node dist/src/backfill-image-info.js`
import 'dotenv/config'
import { sceneCollection } from "./db.js"
import { describeImage } from "./utils.js"

const cursor = sceneCollection.find(
  { "result.image": /^https:/, imageInfo: { $exists: false } },
  { projection: { jobId: 1, "result.image": 1 } },
)
const total = await sceneCollection.countDocuments({ "result.image": /^https:/, imageInfo: { $exists: false } })
let done = 0, failed = 0
const CONCURRENCY = 4
const workers = Array.from({ length: CONCURRENCY }, async () => {
  for await (const doc of cursor) {
    try {
      const res = await fetch(doc.result.image, { signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const info = describeImage(Buffer.from(await res.arrayBuffer()))
      await sceneCollection.updateOne({ _id: doc._id }, { $set: { imageInfo: info } })
    } catch (err) {
      failed++
      console.error(`${doc.jobId}: ${(err as Error).message}`)
    }
    if (++done % 500 === 0) console.log(`${done}/${total}`)
  }
})
await Promise.all(workers)
console.log(`done: ${done} processed, ${failed} failed`)
process.exit(0)
