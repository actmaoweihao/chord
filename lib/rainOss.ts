import { createHash, createHmac } from "crypto"

export interface RainOssConfig {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  publicBaseUrl: string
}

interface UploadResult {
  objectKey: string
  url: string
}

function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex")
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest()
}

function getSignatureKey(secret: string, dateStamp: string, region: string, service: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, dateStamp)
  const kRegion = hmac(kDate, region)
  const kService = hmac(kRegion, service)
  return hmac(kService, "aws4_request")
}

function sanitizeFileName(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 120) || "audio.webm"
}

export function resolveRainOssConfigFromEnv(): RainOssConfig | null {
  const endpointRaw = process.env.RAIN_OSS_ENDPOINT || process.env.OSS_ENDPOINT
  const accessKeyId = process.env.RAIN_OSS_ACCESS_KEY_ID || process.env.OSS_ACCESS_KEY_ID
  const secretAccessKey = process.env.RAIN_OSS_SECRET_ACCESS_KEY || process.env.OSS_SECRET_ACCESS_KEY
  const bucket = process.env.RAIN_OSS_BUCKET || process.env.OSS_BUCKET || "music"
  const region = process.env.RAIN_OSS_REGION || process.env.OSS_REGION || "cn-nb1"
  const endpoint = endpointRaw?.replace(/^https?:\/\//, "").replace(/\/+$/, "")
  const publicBaseUrl =
    process.env.RAIN_OSS_PUBLIC_BASE_URL ||
    process.env.OSS_PUBLIC_BASE_URL ||
    `https://${bucket}.${endpoint || `${region}.rains3.com`}`

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    return null
  }

  return {
    endpoint,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    publicBaseUrl: publicBaseUrl.replace(/\/+$/, ""),
  }
}

export async function uploadAudioToRainOss(
  config: RainOssConfig,
  file: File,
  prefix: string,
): Promise<UploadResult> {
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "")
  const dateStamp = amzDate.slice(0, 8)
  const objectKey = `${prefix}/${Date.now()}-${sanitizeFileName(file.name || "audio.webm")}`
  const host = `${config.bucket}.${config.endpoint}`
  const url = `https://${host}/${objectKey}`
  const bodyBuffer = Buffer.from(await file.arrayBuffer())
  const payloadHash = sha256Hex(bodyBuffer)
  const contentType = file.type || "application/octet-stream"

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`
  const signedHeaders = "content-type;host;x-amz-content-sha256;x-amz-date"
  const canonicalRequest =
    `PUT\n/${objectKey}\n\n` +
    `${canonicalHeaders}\n` +
    `${signedHeaders}\n` +
    `${payloadHash}`
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`
  const stringToSign =
    `AWS4-HMAC-SHA256\n${amzDate}\n${credentialScope}\n${sha256Hex(canonicalRequest)}`
  const signingKey = getSignatureKey(config.secretAccessKey, dateStamp, config.region, "s3")
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex")
  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": contentType,
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: authorization,
    },
    body: bodyBuffer,
  })

  if (!response.ok) {
    const errorText = await response.text()
    throw new Error(`OSS上传失败(${response.status}): ${errorText.slice(0, 240)}`)
  }

  return {
    objectKey,
    url: `${config.publicBaseUrl}/${objectKey}`,
  }
}
