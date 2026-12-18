import B2 from "backblaze-b2";
// @ts-ignore
import { saveAuthContext } from 'backblaze-b2/lib/utils.js'
import { configCollection, findUploadedImage } from "./db.js";
import { imageInfo } from "../types/jobResult.js";

const b2 = new B2({
  applicationKeyId: process.env.B2_KEY_ID!,
  applicationKey: process.env.B2_APP_KEY!,
})

const TOKEN_LIFETIME = 23 * 60 * 60 * 1000 // 24 hours (-1 for safety)

const authCache = configCollection.findOne({ key: "b2Auth" })

const authorize = async () => {
  // check cache
  const cache = await authCache
  if (cache && cache.expiration > Date.now()) {
    saveAuthContext(b2, cache.value)
    return cache.value
  }
  // authorize
  const authPromise = b2.authorize()
    .then(res => {
      // save to cache
      configCollection.updateOne(
        { key: "b2Auth" },
        { $set: { value: res.data, expiration: Date.now() + TOKEN_LIFETIME } },
        { upsert: true }
      )
      return res.data
    })
  return authPromise
}

// rescrapes mostly return the same image and every copy counts against the bucket's storage cap, but
// the bucket's lifecycle hides files 30 days after upload: reusing only younger uploads leaves a job's
// image at least a week to live
const REUSE_WINDOW_MS = 24 * 24 * 60 * 60 * 1000

export async function uploadImage(base64: string, jobID: string, info: imageInfo | null): Promise<{ url: string, uploadedAt: string } | null> {
  // without B2 configured (local dev) the image stays inline as base64
  if (!base64 || !process.env.B2_KEY_ID) return null
  if (info) {
    const existing = await findUploadedImage(info.hash, new Date(Date.now() - REUSE_WINDOW_MS))
      .catch(err => console.error(`Looking up image ${info.hash} failed:`, err.message))
    if (existing) return existing
  }
  // cache b2 token in mongo
  await authorize()
  const [meta, data] = base64.split(";base64,")
  const [_,mimetype] = meta.split("data:")
  const buffer = Buffer.from(data, 'base64')
  // B2 answers 503 when the assigned upload pod is busy; its docs say to get a new upload URL and
  // retry (backblaze-b2's built-in axios-retry skips POSTs)
  for (let attempt = 1; ; attempt++) {
    const { data: uploadURLResponse } = await b2.getUploadUrl({ bucketId: process.env.B2_BUCKET_ID! })
    const { uploadUrl, authorizationToken } = uploadURLResponse
    try {
      await b2.uploadFile({
        uploadUrl,
        mime: mimetype,
        uploadAuthToken: authorizationToken,
        fileName: jobID,
        data: buffer
      })
      return { url: `${process.env.CDN_URL}/${jobID}`, uploadedAt: new Date().toISOString() }
    } catch (err: any) {
      if (attempt >= 3 || ![500, 503].includes(err.response?.status)) throw err
    }
  }
}