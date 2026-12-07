import "server-only";

import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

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

export function putAsset(storage: Storage, key: string, body: Uint8Array, contentType: string) {
  return storage.client.send(new PutObjectCommand({
    Bucket: storage.bucket, Key: key, Body: body, ContentType: contentType, ContentLength: body.byteLength,
  }), { abortSignal: AbortSignal.timeout(20_000) });
}

export function fetchAsset(storage: Storage, key: string) {
  return storage.client.send(new GetObjectCommand({ Bucket: storage.bucket, Key: key }), {
    abortSignal: AbortSignal.timeout(20_000),
  });
}

export function removeAsset(storage: Storage, key: string) {
  return storage.client.send(new DeleteObjectCommand({ Bucket: storage.bucket, Key: key }), {
    abortSignal: AbortSignal.timeout(20_000),
  });
}
