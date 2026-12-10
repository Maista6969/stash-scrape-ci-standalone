import { createHash } from "node:crypto"
import { imageSize } from "image-size"
import { imageInfo } from "../types/jobResult.js"
// help text
export const helpText = `
scrape-ci-standalone
  / - here
  /api/result/:id - retrieve job result ({ pending: true } while still running)
  /api/scrape - run a scrape job
    auth - authorization for the request
    url - the URL to scrape
    rescrape - optional, ignore any cached result
    async - optional, respond immediately with { jobId } and scrape in the
            background; poll /api/result/:jobId (omit for the full result
            in the response)
  /api/update - force update scrapers; responds with
    { updated: [{ package_id, before, after }] } listing version changes
    (before is absent for newly installed packages)

  /api/admin/apikey - manage API keys
    GET /api/admin/apikey - list all API keys with usage
    POST /api/admin/apikey - create a new API key
      note - required, a note to identify the API key
      limit - optional, number of allowed scrapes per day (default: 200)
    DELETE /api/admin/apikey - revoke an API key (kept, not deleted)
      key - required, the API key to revoke
    POST /api/admin/apikey/reactivate - reactivate a revoked API key
      key - required, the API key to reactivate

  /api/admin/scrapes - list recent scrapes
    limit - optional, max results to return (default: 20, max: 100)

  /api/admin/scrapers - list installed scrapers (id, version, package release date)

  /api/admin/scraper - manage individual scraper packages
    POST /api/admin/scraper - install a package from the CommunityScrapers index
      id - required, the package id (e.g. "Altwolia")
    DELETE /api/admin/scraper - uninstall a package
      id - required, the package id

  /upload - submit a new scrape job
  /admin - manage API keys
  /scene?id=:id - view scene result

  apikey can be in any of the following locations:
    body.auth
    ?auth= in query params
    x-api-key header 
`

export type JobID = `${string}1`

// short-unique-id
// https://alex7kom.github.io/nano-nanoid-cc/
// ~7 centuries for collision at 300 scrape/h
// 4 more characters
// suffix with X for version
export const genID = (len = 12): string => {
  const SYMBOLS = '346789ABCDEFGHJKLMNPQRTUVWXYabcdefghijkmnpqrtwxyz'
  let result = ''
  for (let i = 0; i < len; i++) result += SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]
  return result
}

export const genJobID = (): JobID => `${genID(12)}1` as JobID
// runs fn after every previously serialized call has settled, success or not
let queue: Promise<unknown> = Promise.resolve()
export const serialized = <T>(fn: () => Promise<T>): Promise<T> => {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

// key order and null/absent fields don't make two scrapes different
const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon)
  : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canon(x)]))
    : v
// images compare by content hash when both jobs recorded one, otherwise only by presence,
// since the CDN URL differs for every job even when the picture didn't
type comparableDoc = { error?: string | null, result?: Record<string, unknown>, imageInfo?: imageInfo | null }
const comparable = (doc: comparableDoc, byHash: boolean) =>
  JSON.stringify(canon({ ...doc.result, image: byHash ? doc.imageInfo!.hash : !!doc.result?.image, error: doc.error }))
export const sameResult = (a: comparableDoc, b: comparableDoc): boolean => {
  const byHash = !!(a.imageInfo && b.imageInfo)
  return comparable(a, byHash) === comparable(b, byHash)
}

export const describeImage = (image: string | Buffer | null | undefined): imageInfo | null => {
  const buffer = Buffer.isBuffer(image) ? image : image ? Buffer.from(image.split(";base64,")[1] ?? "", "base64") : null
  if (!buffer?.length) return null
  let size: { width?: number, height?: number } = {}
  try { size = imageSize(buffer) } catch { /* unknown format: keep the hash, skip dimensions */ }
  return { hash: createHash("sha256").update(buffer).digest("hex").slice(0, 16), width: size.width ?? null, height: size.height ?? null, bytes: buffer.length }
}
