import { logEntry } from "./stashapp.js";

export interface partialJobResult {
  result?: sceneResult;
  error?: string;
  runnerInfo: runnerInfo;
  stashInfo: stashInfo;
}

export interface jobResult {
  result?: sceneResult; // absent when the scrape failed
  error?: string;
  runnerInfo: runnerInfo;
  stashInfo?: stashInfo; // absent when the job failed before reaching Stash
  jobId: string; // nanoid generated id with limited alphabet
  imageInfo?: imageInfo | null; // absent on jobs stored before it was recorded
  logs: logEntry[];
}

// the stored image URL can change between scrapes of the same image (each upload is named after its job), so history compares this instead
export interface imageInfo {
  hash: string;
  width: number | null; // null when image-size doesn't know the format
  height: number | null;
  bytes: number;
  uploadedAt?: string; // when the stored file was uploaded, kept from the earlier job when its upload is reused; absent while the image is inline
}

export interface runnerInfo {
  scraperId?: string;
  scraperName?: string;
  scraperVersion?: string;
  url: string;
  scrapeType: "scene";
  date: string; // ISO date string
}

// matches the shape of Stash's `{ version { version hash } }` GraphQL query
// (see getStashInfo in stash-app.ts), not a flat { version, hash }
export interface stashInfo {
  version: {
    version: string;
    hash: string;
  };
}

// mirrors Stash's own ScrapedScene shape (relational fields stay as
// objects, e.g. `{ name }`), rather than flattening them to strings
export interface sceneResult {
  title: string;
  code: string | null;
  date: string | null;
  director: string | null;
  duration: string | null;
  details: string | null;
  image: string | null;
  urls: string[] | null;
  performers: { name: string; gender: string | null }[] | null;
  studio: { name: string; parent: { name: string } | null } | null;
  groups: { name: string }[] | null;
  movies: { name: string }[] | null;
  tags: { name: string }[] | null;
}
