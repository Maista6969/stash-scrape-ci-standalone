function replaceShared(data) {
  // stashInfo is absent on jobs that failed before reaching Stash
  // simple replacement
  replaceResult(data.stashInfo?.version?.version, "runner-version");
  replaceResult(data.runnerInfo?.scrapeType, "scrape-type");
  replaceResult(data.runnerInfo?.scraperId, "scrape-id");
  // complex replacements
  replaceResult(
    data.runnerInfo.date,
    "runner-date",
    formatDate(data.runnerInfo.date),
  );
  replaceResult(
    data.stashInfo?.version?.hash,
    "runner-hash",
    ` (${data.stashInfo?.version?.hash})`,
  );
  // set url
  setUrl("scrape-url", data.runnerInfo.url);
  setUrl(
    "job-id",
    `${window.location.origin}/${data.runnerInfo.scrapeType}?id=${data.jobId}`,
    data.jobId,
  );
  // manual replacements
  const scraperVersion = data.runnerInfo?.scraperVersion;
  if (scraperVersion)
    setUrl(
      "scraper-hash",
      `https://github.com/stashapp/CommunityScrapers/commit/${scraperVersion}`,
      ` (${scraperVersion})`,
    );

  // if error, show error message
  if (data.error) {
    const errorContainer = document.getElementById("error-box");
    errorContainer.classList.remove("hidden");
    const errorMessage = document.getElementById("error-text");
    errorMessage.textContent = data.error;
  }

  // add image
  if (data?.result?.image) {
    const imageContainer = document.getElementById("result-image");
    imageContainer.dataset.src = data.result.image;
    imageContainer.classList.remove("hidden");
    // dimensions recorded at scrape time; most result changes are a resized image
    const info = data.imageInfo;
    if (info?.width) document.getElementById("result-image-placeholder").textContent += ` (${info.width}×${info.height}, ${Math.round(info.bytes / 1024)} kB)`;
    const imageParent = document.getElementById("result-image-container");
    imageParent.onclick = () => {
      imageContainer.src = imageContainer.dataset.src;
      document.getElementById("result-image-placeholder").remove();
    };
  } else {
    document.getElementById("result-image-placeholder").textContent =
      "No image scraped";
  }

  // add urls
  if (data?.result?.urls?.[Symbol.iterator]) {
    document.getElementById("url-placeholder").remove();
    const urlContainer = document.getElementById("result-urls");
    for (const newURL of data.result.urls) {
      const newURLLi = document.createElement("li");
      const newAnchor = document.createElement("a");
      newAnchor.textContent = newURL;
      newAnchor.href = newURL;
      newAnchor.target = "_blank";
      newAnchor.rel = "noopener noreferrer";
      newAnchor.textContent = newURL;
      newURLLi.appendChild(newAnchor);
      urlContainer.appendChild(newURLLi);
    }
  }

  // no early return: failed scrapes have no tags but still need their logs below
  if (data.result?.tags?.length) {
    document.getElementById("tag-placeholder").remove();
    const tagContainer = document.getElementById("tag-list");
    for (const tag of data.result.tags) {
      const newTagLi = document.createElement("li");
      const newTagSpan = document.createElement("span");
      newTagSpan.classList = "tag-item badge bg-none";
      newTagSpan.textContent = tag.name;
      newTagLi.appendChild(newTagSpan);
      tagContainer.appendChild(newTagLi);
    }
  }

  // add logs
  const logContainer = document.getElementById("logs");
  if (data?.logs?.[Symbol.iterator]) {
    for (const log of data.logs) {
      const logRow = document.createElement("div");
      logRow.classList = "row";
      const logTime = document.createElement("div");
      logTime.classList = "log-time";
      logTime.textContent = formatDate(log.time);
      const logLevel = document.createElement("div");
      logLevel.classList = log.level.toLowerCase();
      logLevel.textContent = log.level;
      const logMessage = document.createElement("div");
      logMessage.classList = "col col-sm-9";
      logMessage.textContent = log.message;
      logRow.appendChild(logTime);
      logRow.appendChild(logLevel);
      logRow.appendChild(logMessage);
      logContainer.appendChild(logRow);
    }
    // if count is 30, logs were cut off
    if (data.logs.length === 30) {
      const logRow = document.createElement("div");
      logRow.classList = "row";
      const logMessage = document.createElement("div");
      logMessage.classList = "col col-sm-12";
      logMessage.textContent =
        "Log limit reached (30). Some logs may have been cut off.";
      logRow.appendChild(logMessage);
      logContainer.appendChild(logRow);
    }
  }
}
