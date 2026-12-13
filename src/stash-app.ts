import { getLastScraperUpdate, setLastScraperUpdate } from "./db.js"
import { serialized } from "./utils.js"
import { scraperSearch } from "./scraper-index.js"
import { scraperPackage } from "../types/scraperIndex.js"
import { installedPackage, logEntry } from "../types/stashapp.js"
import axios from "axios"
import { sceneResult, stashInfo, partialJobResult } from "../types/jobResult.js"
import crypto from "crypto"

export const SCRAPER_SOURCE = "https://stashapp.github.io/CommunityScrapers/stable/index.yml"

export class StashApp {
  private STASH_URL: string
  private STASH_API_KEY: string | undefined
  constructor() {
    this.STASH_URL = process.env.STASH_URL || "http://stash:9999/graphql"
    this.STASH_API_KEY = process.env.STASH_API_KEY
  }

  callGQL = (query: string, variables = {}, timeout = 0) =>
    axios.post(this.STASH_URL, {
      query, variables
    }, {
      timeout,
      headers: {
        'Content-Type': 'application/json',
        'ApiKey': this.STASH_API_KEY
      }
    })
      .then(res => {
        if (res.data?.errors) { throw new Error(`GQL Error: ${JSON.stringify(res.data?.errors)}`) }
        return res.data.data
      })
  
  getStashInfo = async (): Promise<stashInfo> => this.callGQL(`
    query { version {
      version hash
    }}`)

  // get scraper version info
  getPkgVersion = async (id: string): Promise<string | undefined> => this.callGQL(`query {
    installedPackages(type: Scraper) {
      package_id version
    }}`).then(data => {
      const pkg = data.installedPackages.find((pkg: installedPackage) => pkg.package_id === id)
      return pkg?.version
    })

  // in the scrape queue so an update never swaps scraper files under a running scrape
  checkUpdatePackages = (force = false) => serialized(async () => {
    const lastUpdate = await getLastScraperUpdate()
    // check if within update period
    if (force || !lastUpdate) {
      console.log("Updating scrapers...")
      await this.updateScrapers()
        .then(jobId => this.awaitJobFinished(jobId))
      // update user agent
      getChromeUA()
        .then(userAgent => this.updateUA(userAgent))
      // scraper diagnostics (xpath matches, Python stderr) only enter Stash's log cache at Debug
      await this.setLogLevel("Debug")
      console.log("Scrapers updated")
      // reload scrapers
      await this.reloadScrapers()
      // push update
      setLastScraperUpdate()
    } else {
      console.log("Scrapers already up to date")
    }
  })

  getJobStatus = async (jobId: Number): Promise<"FINISHED" | "FAILED" | "RUNNING" | "PENDING"> =>
    this.callGQL(`query ($id: ID!) {
      findJob(input: { id: $id }) {
        status
      }}`, { id: jobId })
      .then(data => data?.findJob.status)

  awaitJobFinished = async (jobId: Number) =>
    new Promise((resolve, reject) => {
      const interval = setInterval(async () => {
        const status = await this.getJobStatus(jobId)
        if (status === 'FINISHED') {
          clearInterval(interval)
          resolve(true)
        } else if (status === 'FAILED') {
          clearInterval(interval)
          reject(new Error('Job failed'))
        }
      }, 100)
    })

  updateScrapers = async (): Promise<number> =>
    this.callGQL('mutation { updatePackages(type: Scraper) }')
      .then(data => data.updatePackages)

  getExistingScrapers = async (): Promise<string[]> => this.callGQL(`query {
      installedPackages(type: Scraper) { package_id }
    }`).then(data => data.installedPackages.map((pkg: installedPackage) => pkg.package_id))

  // scene_urls is empty for packages without sceneByURL; scrape-ci is scene-only so those never match
  availableScrapers = async (): Promise<scraperPackage[]> => this.callGQL(`query {
      availablePackages(type: Scraper, source: "${SCRAPER_SOURCE}") { package_id name requires { package_id } metadata }
    }`).then(data => data.availablePackages.map((pkg: any): scraperPackage => ({
      id: pkg.package_id,
      name: pkg.name,
      sites: pkg.metadata.scene_urls ?? [],
      requires: pkg.requires.map((r: any) => r.package_id),
    })))

  getInstalledScrapers = async (): Promise<installedPackage[]> => this.callGQL(`query {
      installedPackages(type: Scraper) { package_id version date source_package { version date } }
    }`).then(data => data.installedPackages)

  installPackage = (id: String): Promise<number> => this.callGQL(`mutation ($id: String!) {
    installPackages(
      packages: {
        id: $id,
        sourceURL: "${SCRAPER_SOURCE}"
      } type: Scraper
    )}`, { id })
    .then(data => data.installPackages)

  uninstallPackage = (id: String): Promise<number> => this.callGQL(`mutation ($id: String!) {
    uninstallPackages(
      packages: {
        id: $id,
        sourceURL: "${SCRAPER_SOURCE}"
      } type: Scraper
    )}`, { id })
    .then(data => data.uninstallPackages)

  reloadScrapers = async (): Promise<void> => this.callGQL(`mutation { reloadScrapers }`)

  // get log cache (30 items)
  // https://github.com/stashapp/stash/blob/12c4e1f61c49cd4e625a62e9bde7df9e02c0c47c/internal/log/logger.go#L113
  // the log is shared by every scrape, so this only isolates one scrape's lines while scrapes are serialized
  getLogs = async (start: Date, end: Date): Promise<logEntry[]> => this.callGQL(`{ logs { time level message } }`)
    .then(data => data.logs.reverse()) // reverse to get latest first
    .then((logs: logEntry[]) => logs.filter(log => {
      const t = new Date(log.time).getTime()
      return t >= start.getTime() && t <= end.getTime()
    }))

  setLogLevel = async (logLevel: string): Promise<void> => this.callGQL(`mutation ($logLevel: String!) {
    configureGeneral(input: { logLevel: $logLevel }) { logLevel }}`, { logLevel })

  updateUA = async (userAgent: String): Promise<void> => this.callGQL(`mutation ($userAgent: String!) {
    configureScraping(input: { scraperUserAgent: $userAgent })
    { scraperUserAgent }}`, { userAgent })

  migrateDatabase = async (): Promise<void> => this.callGQL(`mutation {
    migrate(input: { backupPath: "/config/${crypto.randomBytes(16).toString("hex")}-migration.sqlite" })
  }`)

  scrape = (url: string): Promise<sceneResult> =>
    // a hung scrape would otherwise hold the scrape lock forever
    this.callGQL(sceneQuery, { url }, 60_000)
      .then(data => data.scrapeSceneURL)

  async startScrape(url: string): Promise<partialJobResult> {
    const stashInfo = await this.getStashInfo()
    let error, result
    try {
      result = await this.scrape(url)
    } catch (err: unknown) {
      error = (err as Error).message
      console.error(`Error during scrape: ${(err as Error).message}`)
    }
    return {
      result,
      error,
      runnerInfo: {
        url,
        scrapeType: "scene",
        date: new Date().toISOString(),
      },
      stashInfo
    }
  }

  urlSeachScrapers = async (url: string) => scraperSearch(url, this)
}

export interface scraperUpdate {
  package_id: string;
  before?: string; // absent for newly installed packages
  after: string;
}

// migrate + forced scraper update, reporting which packages changed version;
// shared by POST /api/update and the Discord /update_scrapers command
export const updateScrapersWithDiff = async (): Promise<scraperUpdate[]> => {
  const stash = new StashApp()
  const before = await stash.getInstalledScrapers()
  await stash.migrateDatabase()
  await stash.checkUpdatePackages(true)
  const after = await stash.getInstalledScrapers()
  const beforeVersions = new Map(
    before.map((pkg): [string, string] => [pkg.package_id, pkg.version]),
  )
  return after
    .filter((pkg) => beforeVersions.get(pkg.package_id) !== pkg.version)
    .map((pkg) => ({
      package_id: pkg.package_id,
      before: beforeVersions.get(pkg.package_id),
      after: pkg.version,
    }))
}

// get chrome useragent
const getChromeUA = (): Promise<string> =>
  axios.get("https://jnrbsn.github.io/user-agents/user-agents.json")
    .then(res => res.data)
    .then(userAgents => userAgents[3])

// static query definitions
const sceneQuery = `query ($url: String!) {
  scrapeSceneURL(url: $url) {
    title
    code
    date
    director
    duration
    details
    urls
    image
    performers { name gender }
    studio { name parent { name } }
    groups { name } movies { name }
    tags { name }
  }}`