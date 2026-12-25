import { randomUUID } from "node:crypto";
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env.js";
import { AppError } from "./errors.js";

/**
 * Object storage for test data (Cloudflare R2 in production, MinIO locally). Any S3-compatible service works.
 * The database stores only the KEY of each file; the bytes live here.
 * Only metadata operations are needed in Task 5. Task 6/8 add reading file contents.
 */

let cached: { client: S3Client; bucket: string } | undefined;

function storage(): { client: S3Client; bucket: string } {
  if (cached) return cached;
  if (!env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
    throw new AppError(503, "STORAGE_NOT_CONFIGURED", "Test-data storage is not configured on this server.");
  }
  cached = {
    bucket: env.S3_BUCKET,
    client: new S3Client({
      region: env.S3_REGION,
      ...(env.S3_ENDPOINT ? { endpoint: env.S3_ENDPOINT } : {}),
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
      // Newer SDK versions add CRC32 checksums by default. Inside a PRESIGNED URL that makes the
      // browser upload fail ("BadDigest"), and some S3-compatible stores reject it outright.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
  return cached;
}

/**
 * Every upload gets a NEW unique key and a key is never overwritten. So a given key always means
 * the same bytes, which lets the judge cache test data by key forever without invalidation.
 */
export function newTestFileKeys(problemId: string, testCaseId: string): { inputKey: string; outputKey: string } {
  const base = `problems/${problemId}/tests/${testCaseId}`;
  return { inputKey: `${base}/in-${randomUUID()}`, outputKey: `${base}/out-${randomUUID()}` };
}

/**
 * A short-lived URL the admin's BROWSER uses to upload one file straight to the bucket (HTTP PUT),
 * so the bytes never pass through our API. The exact Content-Length is part of the signature:
 * the upload is rejected if the body is a different size.
 */
export async function createUploadUrl(key: string, sizeBytes: number): Promise<string> {
  const { client, bucket } = storage();
  return getSignedUrl(client, new PutObjectCommand({ Bucket: bucket, Key: key, ContentLength: sizeBytes }), {
    expiresIn: env.UPLOAD_URL_TTL_SECONDS,
  });
}

export async function createDownloadUrl(key: string, expiresInSeconds = 300): Promise<string> {
  const { client, bucket } = storage();
  return getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: expiresInSeconds });
}

/** Returns the object's size, or null if it does not exist. */
export async function headObject(key: string): Promise<{ sizeBytes: number } | null> {
  const { client, bucket } = storage();
  try {
    const result = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return { sizeBytes: result.ContentLength ?? 0 };
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) return null;
    throw error;
  }
}

/**
 * Reads a small text object (used for sample test cases, which are shown on the problem page).
 * Refuses anything larger than `maxBytes`, so a wrong key can never pull a huge file into memory.
 */
export async function getObjectText(key: string, maxBytes: number): Promise<string> {
  const { client, bucket } = storage();
  try {
    const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    if ((result.ContentLength ?? 0) > maxBytes) throw new Error(`object is larger than ${maxBytes} bytes`);
    return (await result.Body?.transformToString("utf-8")) ?? "";
  } catch (error) {
    throw new AppError(502, "STORAGE_ERROR", "Could not load the problem's sample data.", undefined, error);
  }
}

/** Deleting a missing object is not an error in S3. */
export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = storage();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** Server-side copy: the bytes never leave the storage service. */
export async function copyObject(sourceKey: string, destinationKey: string): Promise<void> {
  const { client, bucket } = storage();
  await client.send(
    new CopyObjectCommand({
      Bucket: bucket,
      Key: destinationKey,
      CopySource: encodeURIComponent(`${bucket}/${sourceKey}`).replace(/%2F/g, "/"),
    }),
  );
}
