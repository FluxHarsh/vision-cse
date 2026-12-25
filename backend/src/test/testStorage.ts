import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  ListObjectsV2Command,
  S3Client,
} from "@aws-sdk/client-s3";

// Tests use their OWN bucket (never the real one), on the MinIO container from docker-compose.
export const TEST_S3 = {
  endpoint: process.env.TEST_S3_ENDPOINT ?? "http://localhost:9000",
  bucket: "arena-test",
  accessKeyId: process.env.TEST_S3_ACCESS_KEY_ID ?? "arena_minio",
  secretAccessKey: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "arena_minio_password",
};

/** Throws unless the bucket name ends in "-test", so tests can never delete real test data. */
export function assertTestBucket(bucket: string): void {
  if (!bucket.endsWith("-test")) {
    throw new Error(`Refusing to run tests against bucket "${bucket}". Test buckets must end in "-test".`);
  }
}

export function testS3Client(): S3Client {
  return new S3Client({
    region: "auto",
    endpoint: TEST_S3.endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: TEST_S3.accessKeyId, secretAccessKey: TEST_S3.secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

/** Creates the test bucket if needed and empties it, so every test run starts clean. */
export async function prepareTestBucket(): Promise<void> {
  assertTestBucket(TEST_S3.bucket);
  const client = testS3Client();
  try {
    await client.send(new CreateBucketCommand({ Bucket: TEST_S3.bucket }));
  } catch (error) {
    const name = (error as { name?: string }).name;
    if (name !== "BucketAlreadyOwnedByYou" && name !== "BucketAlreadyExists") throw error;
  }
  for (;;) {
    const listed = await client.send(new ListObjectsV2Command({ Bucket: TEST_S3.bucket }));
    const keys = (listed.Contents ?? []).flatMap((object) => (object.Key ? [{ Key: object.Key }] : []));
    if (keys.length === 0) break;
    await client.send(new DeleteObjectsCommand({ Bucket: TEST_S3.bucket, Delete: { Objects: keys } }));
  }
}
