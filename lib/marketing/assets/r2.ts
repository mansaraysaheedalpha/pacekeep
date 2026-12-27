import "server-only";

import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ASSET_PROBE_BYTES, DOWNLOAD_URL_SECONDS, UPLOAD_URL_SECONDS } from "./constants";
import { assetContentType, assetDisposition } from "./logic";

type Storage = { client: S3Client; bucket: string };
let storage: Storage | undefined;

export function r2Storage(): Storage | null {
  if (storage) return storage;
  const {
    R2_BUCKET_NAME: bucket, R2_ENDPOINT: endpoint,
    R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = process.env;
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey) return null;
  if (!/^https:\/\/[\da-f]{32}(?:\.(?:eu|us|fedramp))?\.r2\.cloudflarestorage\.com\/?$/i.test(endpoint)) return null;
  const client = new S3Client({
    endpoint, region: "auto", forcePathStyle: true, maxAttempts: 2,
    credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: "WHEN_REQUIRED",
  });
  storage = { client, bucket };
  return storage;
}

export function signAssetUpload(storage: Storage, asset: { objectKey: string; contentType: string; sizeBytes: number; name: string }) {
  return getSignedUrl(storage.client, new PutObjectCommand({
    Bucket: storage.bucket, Key: asset.objectKey, ContentType: asset.contentType,
    ContentLength: asset.sizeBytes, IfNoneMatch: "*",
    ContentDisposition: assetDisposition(asset.name), CacheControl: "private, no-store",
  }), {
    expiresIn: UPLOAD_URL_SECONDS,
    signableHeaders: new Set(["content-type", "content-length", "if-none-match", "content-disposition", "cache-control"]),
  });
}

export async function verifyAssetUpload(storage: Storage, asset: { objectKey: string; sizeBytes: number; contentType: string }) {
  const input = { Bucket: storage.bucket, Key: asset.objectKey };
  const options = { abortSignal: AbortSignal.timeout(15_000) };
  const metadata = await storage.client.send(new HeadObjectCommand(input), options);
  if (metadata.ContentLength !== asset.sizeBytes || metadata.ContentType !== asset.contentType || metadata.ContentEncoding || !metadata.ETag) return false;
  const probeSize = Math.min(ASSET_PROBE_BYTES, asset.sizeBytes);
  const probe = await storage.client.send(new GetObjectCommand({
    ...input, Range: `bytes=0-${probeSize - 1}`, IfMatch: metadata.ETag,
  }), options);
  if (!probe.Body || probe.ContentLength !== probeSize) {
    await probe.Body?.transformToWebStream().cancel();
    return false;
  }
  return assetContentType(await probe.Body.transformToByteArray()) === asset.contentType;
}

export function signAssetDownload(storage: Storage, key: string) {
  return getSignedUrl(storage.client, new GetObjectCommand({
    Bucket: storage.bucket, Key: key,
  }), { expiresIn: DOWNLOAD_URL_SECONDS });
}

export async function readAsset(storage: Storage, asset: { objectKey: string; sizeBytes: number }) {
  const file = await storage.client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: asset.objectKey }), {
    abortSignal: AbortSignal.timeout(30_000),
  });
  if (!file.Body || file.ContentLength !== asset.sizeBytes) {
    await file.Body?.transformToWebStream().cancel();
    throw new Error("The stored file does not match its record.");
  }
  return new Uint8Array(await file.Body.transformToByteArray());
}

export async function readAssetRange(storage: Storage, key: string, firstByte: number, lastByte: number) {
  const part = await storage.client.send(new GetObjectCommand({
    Bucket: storage.bucket, Key: key, Range: `bytes=${firstByte}-${lastByte}`,
  }), { abortSignal: AbortSignal.timeout(30_000) });
  if (!part.Body || part.ContentLength !== lastByte - firstByte + 1) {
    await part.Body?.transformToWebStream().cancel();
    throw new Error("The stored file does not match its record.");
  }
  return new Uint8Array(await part.Body.transformToByteArray());
}

export function removeAsset(storage: Storage, key: string) {
  return storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: key }), {
    abortSignal: AbortSignal.timeout(10_000),
  });
}
