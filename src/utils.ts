import { createHash } from "node:crypto"
import { imageSize } from "image-size"
import { imageInfo } from "../types/jobResult.js"
// help text
export const helpText = `
scrape-ci-standalone
  / - here
  /api/result/:id - retrieve job result ({ pending: true } while still running);
    imageInfo { hash, width, height, bytes, uploadedAt } describes the scraped image, since
    the stored image URL can differ between jobs
  /api/history?url= - every finished scrape of a URL, oldest first, as
    [{ jobId, date, error, same }]; same marks a result identical to the one
    before it (images compared by hash), so runs of same: true are one step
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

  /api/admin/monitor - monitored URLs with their latest scrape and status
    (ok, suspect, regressed, error, snoozed, running, never)
    GET /api/admin/monitor/coverage - scrapers with no monitored URLs yet
    POST /api/admin/monitor/url - monitor a URL (scrapes it for the baseline)
      url - required
    DELETE /api/admin/monitor/url - stop monitoring a URL
      url - required
    POST /api/admin/monitor/scrape - re-scrape a monitored URL now
      url - required
    POST /api/admin/monitor/import - monitor every URL in a scraper's overview.md
      id - required, the package id
    POST /api/admin/monitor/accept - dismiss a "suspect" flag for fields this scene lacks
      url - required
      fields - required, list of field names
    POST /api/admin/monitor/snooze - hide a failure for a while; scraping continues
      url or scraperId - required, one of the two
      until - required, ISO date, or null to unsnooze (also drops the note)
      note - optional, why; shown while snoozed and again once the snooze lapses
    POST /api/admin/monitor/exclude - drop a scraper's rows and block re-adding them
      scraperId - required
      excluded - required, true or false

  /upload - submit a new scrape job
  /admin - manage API keys
  /monitor - monitored URLs and their status
  /scene?id=:id - view scene result; arrows page through the URL's history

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
