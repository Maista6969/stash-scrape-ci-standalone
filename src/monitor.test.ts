import { test } from "node:test"
import assert from "node:assert/strict"
import { applySnooze, classify, nextBaseline, parseOverview, presentFields, isValidPackageId, pickDue, coverage, matchedPattern, siblingFields, staleUrls, outdatedPackages } from "./monitor.js"

test("presentFields ignores empty values", () => {
  assert.deepEqual(presentFields({ title: "a", details: "", tags: [], studio: { name: "s" }, code: null }), ["studio", "title"])
})

test("a dropped field stays flagged until it returns", () => {
  let baseline = nextBaseline(null, { title: "a", image: "x", date: "d", studio: "s" })
  assert.deepEqual(baseline, ["date", "image", "studio", "title"])
  const broken = { title: "a", date: "d", studio: "s", details: "x" }
  assert.deepEqual(classify({ result: broken }, baseline), { status: "regressed", missing: ["image"], suspect: [] })
  baseline = nextBaseline(baseline, broken)
  assert.deepEqual(classify({ result: broken }, baseline).status, "regressed")
  baseline = nextBaseline(baseline, { title: "b", image: "y", date: "2026", studio: "s", code: "c" })
  assert.deepEqual(baseline, ["code", "date", "image", "studio", "title"])
})

test("errors and pending scrapes never move the baseline", () => {
  assert.deepEqual(nextBaseline(["title"], undefined), ["title"])
  assert.equal(classify({ error: "boom" }, ["title"]).status, "error")
  assert.equal(classify({ pending: true }, ["title"]).status, "running")
  assert.equal(classify(undefined, null).status, "never")
})

test("parseOverview handles all three table layouts", () => {
  const studioOnly = `Scraper has been tested on 2026-08-31

| Studio    | URL                       |
| :-------- | :------------------------ |
| 18 Virgin | https://a.com/episode/1/  |
`
  assert.deepEqual(parseOverview(studioOnly), [{ url: "https://a.com/episode/1/", studio: "18 Virgin", network: null }])
  const withNetwork = `| Network | Studio | URL |
| --- | --- | --- |
| Net | Stu | https://b.com/x |
| Net | Bad | not a url |`
  assert.deepEqual(parseOverview(withNetwork), [{ url: "https://b.com/x", studio: "Stu", network: "Net" }])
  const withScraper = `| Studio | URL | Scraper |
| :-- | :-- | :-- |
| CFNM | https://c.com/s.html | oldStyle |`
  assert.deepEqual(parseOverview(withScraper), [{ url: "https://c.com/s.html", studio: "CFNM", network: null }])
  assert.deepEqual(parseOverview("no table here"), [])
})

test("package ids allow dots and ampersands but not traversal", () => {
  assert.ok(isValidPackageId("R18.dev"))
  assert.ok(isValidPackageId("Babes&Stars"))
  assert.ok(!isValidPackageId(".."))
  assert.ok(!isValidPackageId("a/b"))
  assert.ok(!isValidPackageId(undefined))
})

test("pickDue serializes and spaces each scraper file", () => {
  const H = 3600_000, D = 24 * H, now = 30 * D
  const urls = [
    { url: "a1", scraperId: "A" }, { url: "a2", scraperId: "A" },
    { url: "b1", scraperId: "B" },
    { url: "c1", scraperId: "C" },
    { url: "d1", scraperId: "D" },
  ]
  const last = new Map([
    ["a1", now - 10 * D],            // A: a2 never scraped, so it goes first
    ["b1", now - 8 * D],             // B: due
    ["c1", now - 3 * D],             // C: scraped within the week
  ])
  assert.deepEqual(pickDue(urls, last, new Set(["D"]), now, 7 * D, H, 5), ["a2", "b1"])
  last.set("a2", now - 30 * 60_000)  // A scraped half an hour ago: a1 is due but must wait out the gap
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 5), ["d1", "b1"])
  // slots cap the pick, most overdue first (d1 was never scraped)
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 1), ["d1"])
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 0), [])
})

test("a URL scraped with an outdated scraper is checked right away", () => {
  const H = 3600_000, D = 24 * H, now = 30 * D
  const urls = [{ url: "a1", scraperId: "A" }, { url: "b1", scraperId: "B" }, { url: "b2", scraperId: "B" }]
  const last = new Map([["a1", now - 8 * D], ["b1", now - 3 * D], ["b2", now - 2 * D]])
  const stale = new Set(["b1", "b2"])
  // B's URLs ran an older scraper version, so one goes ahead of the merely overdue a1
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 5, stale), ["b1", "a1"])
  // the per-file gap still applies to an updated scraper
  last.set("b2", now - 30 * 60_000)
  stale.delete("b2")
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 5, stale), ["a1"])
  // once every URL has run the current version, B is back on the weekly cycle
  last.set("b1", now - H)
  stale.delete("b1")
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 5, stale), ["a1"])
})

test("failing URLs of an updated scraper are checked before its healthy ones", () => {
  const H = 3600_000, D = 24 * H, now = 30 * D
  const urls = [
    { url: "b1", scraperId: "B" }, { url: "b2", scraperId: "B" }, { url: "b3", scraperId: "B" },
    { url: "c1", scraperId: "C" }, { url: "c2", scraperId: "C" },
  ]
  const last = new Map([["b1", now - 5 * D], ["b2", now - 4 * D], ["b3", now - 3 * D], ["c1", now - 2 * D], ["c2", now - 2 * D]])
  const stale = new Set(["b1", "b2", "b3", "c1", "c2"])
  // b3 was added last and scraped most recently, but it's the one the fix is for
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 5, stale, new Set(["b3"])), ["b3", "c1"])
  // a failing URL with no newer scraper version gets no head start
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 5, new Set(["c1", "c2"]), new Set(["b3"])), ["c1"])
  // across scrapers, a failing stale URL outranks a healthy stale one
  assert.deepEqual(pickDue(urls, last, new Set(), now, 7 * D, H, 1, stale, new Set(["c2"])), ["c2"])
})

test("staleUrls compares the version each URL was last scraped with", () => {
  const urls = [
    { url: "same", scraperId: "A" }, { url: "old", scraperId: "A" }, { url: "window", scraperId: "A" },
    { url: "noVersionBefore", scraperId: "A" }, { url: "noVersionAfter", scraperId: "A" },
    { url: "pending", scraperId: "A" }, { url: "never", scraperId: "A" }, { url: "orphan", scraperId: "Gone" },
  ]
  const installed = new Map([["A", { version: "new", date: "2026-12-13T19:16:05Z" }]])
  const latest = new Map<string, { scraperVersion?: string | null, date?: string | null, pending?: boolean | null }>([
    ["same", { scraperVersion: "new", date: "2026-12-13T19:30:00Z" }],
    ["old", { scraperVersion: "old", date: "2026-12-01T00:00:00Z" }],
    // scraped after the commit but before the install, so it still ran the old version
    ["window", { scraperVersion: "old", date: "2026-12-13T19:20:00Z" }],
    // scrapes that threw carry no version, so they fall back to the commit date
    ["noVersionBefore", { date: "2026-12-13T19:00:00Z" }],
    ["noVersionAfter", { date: "2026-12-13T19:30:00Z" }],
    ["pending", { pending: true, date: "2026-12-01T00:00:00Z" }],
    ["orphan", { scraperVersion: "x", date: "2026-12-01T00:00:00Z" }],
  ])
  assert.deepEqual([...staleUrls(urls, latest, installed)], ["old", "window", "noVersionBefore"])
})

test("outdatedPackages lists packages behind their source index", () => {
  assert.deepEqual(outdatedPackages([
    { package_id: "A", version: "1", date: "d", source_package: { version: "2", date: "d2" } },
    { package_id: "B", version: "1", date: "d", source_package: { version: "1", date: "d" } },
    { package_id: "Gone", version: "1", date: "d", source_package: null },
  ]), ["A@2"])
})

test("matchedPattern picks the longest pattern the URL contains", () => {
  const patterns = ["houseofyre.com/scenes/", "houseofyre.com/access/scenes/", "site.com/", "site.com/video/"]
  assert.equal(matchedPattern(patterns, "https://www.houseofyre.com/scenes/a_vids.html"), "houseofyre.com/scenes/")
  assert.equal(matchedPattern(patterns, "https://houseofyre.com/access/scenes/a_vids.html"), "houseofyre.com/access/scenes/")
  assert.equal(matchedPattern(patterns, "https://site.com/video/1"), "site.com/video/")
  assert.equal(matchedPattern(patterns, "https://site.com/about"), "site.com/")
  assert.equal(matchedPattern(patterns, "https://other.com/"), null)
})

test("coverage counts URLs and reached URL patterns per package", () => {
  const scrapers = [
    { scraperId: "Net", name: "Net A", patterns: ["a.com/scenes/", "a.com/access/scenes/"] },
    { scraperId: "Net", name: "Net B", patterns: ["c.com/", "c.com/video/"] },
    { scraperId: "Lone", name: "Lone", patterns: ["lone.com/"] },
  ]
  const urls = [
    { url: "https://www.a.com/scenes/x", scraperId: "Net" },
    { url: "https://a.com/scenes/y", scraperId: "Net" },
    // the broader c.com/ pattern stays uncovered: this URL is filed under the more specific one
    { url: "https://tour.c.com/video/w", scraperId: "Net" },
    { url: "https://lone.org/1", scraperId: "Lone" },
    { url: "https://lone.com/1", scraperId: "Other" },
  ]
  assert.deepEqual(coverage(scrapers, urls), [
    { scraperId: "Net", names: ["Net A", "Net B"], patterns: 4, coveredPatterns: 2, urls: 3 },
    { scraperId: "Lone", names: ["Lone"], patterns: 1, coveredPatterns: 0, urls: 1 },
  ])
})

test("an empty or thin result is an error even without a baseline", () => {
  const empty = { title: null, details: null, tags: [] }
  assert.deepEqual(classify({ result: empty }, null), { status: "error", missing: [], suspect: [] })
  assert.deepEqual(classify({ result: empty }, ["title"]), { status: "error", missing: ["title"], suspect: [] })
  assert.equal(nextBaseline(null, empty), null)
  // three fields is what a dead scraper still yields from an og:title, a date and a hard-coded studio
  const thin = { title: "t", date: "d", studio: { name: "s" } }
  assert.deepEqual(classify({ result: thin }, null), { status: "error", missing: [], suspect: [] })
  assert.deepEqual(classify({ result: thin }, ["date", "image", "studio", "title"]), { status: "error", missing: ["image"], suspect: [] })
  assert.equal(nextBaseline(null, thin), null)
  assert.equal(classify({ result: { ...thin, image: "i" } }, null).status, "ok")
})

test("a field broken since this URL's first scrape is suspect through its siblings", () => {
  const full = ["date", "details", "image", "studio", "title"]
  // details selector broke before this URL was added, so its own baseline never had it
  const own = ["date", "image", "studio", "title"]
  const scraped = { date: "d", image: "i", studio: "s", title: "t" }
  assert.deepEqual(classify({ result: scraped }, own, siblingFields([full, full])),
    { status: "suspect", missing: [], suspect: ["details"] })
  // accepting it (the scene really has no details) clears it
  assert.equal(classify({ result: scraped }, own, siblingFields([full, full]), ["details"]).status, "ok")
  // an own-baseline drop outranks a sibling hint
  assert.equal(classify({ result: { date: "d", studio: "s", title: "t", code: "c" } }, own, full).status, "regressed")
  // a field one sibling legitimately lacks (e.g. a studio without codes) isn't expected
  assert.deepEqual(siblingFields([[...full, "code"], full]), full)
  // one sibling (or none with a baseline) isn't enough to set expectations
  assert.deepEqual(siblingFields([full]), [])
  assert.deepEqual(siblingFields([full, null]), [])
})

test("a snooze hides failures until it lapses and never touches healthy states", () => {
  const now = new Date("2026-11-10T12:00:00Z")
  const later = new Date("2026-11-11T12:00:00Z")
  const earlier = new Date("2026-11-09T12:00:00Z")
  const failing = { status: "error" as const, missing: [], suspect: [] }
  assert.equal(applySnooze(failing, later, now).status, "snoozed")
  assert.equal(applySnooze({ ...failing, status: "regressed" }, later, now).status, "snoozed")
  assert.equal(applySnooze({ ...failing, status: "suspect" }, later, now).status, "snoozed")
  assert.equal(applySnooze(failing, earlier, now).status, "error")
  assert.equal(applySnooze(failing, null, now).status, "error")
  assert.equal(applySnooze({ ...failing, status: "ok" }, later, now).status, "ok")
  assert.equal(applySnooze({ ...failing, status: "running" }, later, now).status, "running")
})
