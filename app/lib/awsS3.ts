/**
 * Server-only S3 helpers for temporary invoice uploads.
 * Objects are uploaded before async Textract analysis and deleted afterwards.
 */
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'

function buildS3Client(): S3Client {
  const region = process.env.AWS_REGION
  const accessKeyId = process.env.AWS_ACCESS_KEY_ID
  const secretAccessKey = process.env.AWS_SECRET_ACCESS_KEY
  if (!region || !accessKeyId || !secretAccessKey) {
    throw new Error('AWS credentials not configured (AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY)')
  }
  return new S3Client({ region, credentials: { accessKeyId, secretAccessKey } })
}

const UPLOAD_PREFIX = 'uploads/'
// What makeSafeKey produces: no other slashes, so a key can't point outside the folder.
const UPLOAD_KEY = /^uploads\/\d+-[a-z0-9]*-[a-zA-Z0-9.\-_]*$/

function makeSafeKey(fileName: string): string {
  const safe = fileName.replace(/[^a-zA-Z0-9.\-_]/g, '_').slice(0, 80)
  const rand = Math.random().toString(36).slice(2, 8)
  return `${UPLOAD_PREFIX}${Date.now()}-${rand}-${safe}`
}

export async function uploadToS3({
  bytes,
  contentType,
  fileName,
}: {
  bytes: Uint8Array
  contentType: string
  fileName: string
}): Promise<{ bucket: string; key: string }> {
  const bucket = process.env.AWS_S3_BUCKET
  if (!bucket) throw new Error('AWS_S3_BUCKET is not configured in .env.local')

  const client = buildS3Client()
  const key = makeSafeKey(fileName)

  await client.send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: bytes, ContentType: contentType })
  )
  console.log('[S3] uploaded:', key, `(${(bytes.length / 1024).toFixed(0)} KB)`)
  return { bucket, key }
}

/**
 * Deletes a temporary upload. The key comes from the browser, so only keys that
 * uploadToS3 could have made are accepted, and only in this app's own bucket.
 */
export async function deleteUploadFromS3(key: string): Promise<void> {
  const bucket = process.env.AWS_S3_BUCKET
  if (!bucket || !UPLOAD_KEY.test(key)) {
    console.warn('[S3] delete refused: not a temporary upload')
    return
  }
  try {
    const client = buildS3Client()
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    console.log('[S3] deleted:', key)
  } catch (err) {
    // Non-fatal — log and move on. The object will expire via S3 lifecycle rules.
    console.warn('[S3] delete failed (non-fatal):', err instanceof Error ? err.message : String(err))
  }
}
