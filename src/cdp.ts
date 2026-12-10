// Stash attaches to the shared Chrome's default browser context, so cookies set during one
// scrape (notably Cloudflare's cf_clearance) survive into the next and get it challenged there.
// Must only run between serialized scrapes: clearing mid-scrape would drop a scraper's own cookies.
export const clearBrowserCookies = async (cdpUrl = process.env.CDP_URL): Promise<void> => {
  if (!cdpUrl) return
  const signal = AbortSignal.timeout(10_000)
  const { webSocketDebuggerUrl } = await fetch(`${cdpUrl}/json/version`, { signal }).then(r => r.json())
  const ws = new WebSocket(webSocketDebuggerUrl)
  await new Promise<void>((resolve, reject) => {
    signal.onabort = () => reject(signal.reason)
    ws.onerror = () => reject(new Error(`CDP websocket to ${webSocketDebuggerUrl} failed`))
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Storage.clearCookies" }))
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data))
      if (msg.id !== 1) return
      msg.error ? reject(new Error(`Storage.clearCookies: ${msg.error.message}`)) : resolve()
    }
  }).finally(() => ws.close())
}
