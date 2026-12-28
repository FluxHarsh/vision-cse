import { describe, expect, it } from "vitest";
import { copyObject, createDownloadUrl, createUploadUrl, deleteObject, headObject, newTestFileKeys } from "./storage.js";

describe("newTestFileKeys", () => {
  it("is unique per call and namespaced by problem and test case", () => {
    const a = newTestFileKeys("problem-1", "case-1");
    const b = newTestFileKeys("problem-1", "case-1");
    expect(a.inputKey).toMatch(/^problems\/problem-1\/tests\/case-1\/in-/);
    expect(a.outputKey).toMatch(/^problems\/problem-1\/tests\/case-1\/out-/);
    expect(a.inputKey).not.toBe(b.inputKey); // never overwritten: a key always means the same bytes
  });
});

describe("object storage", () => {
  it("presigned upload URLs sign the size and carry no checksum parameters", async () => {
    const url = new URL(await createUploadUrl("probe/signed.txt", 11));
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toContain("content-length");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    // A checksum inside a presigned URL makes browser uploads fail with BadDigest.
    expect([...url.searchParams.keys()].filter((name) => name.toLowerCase().includes("checksum"))).toEqual([]);
  });

  it("upload, head, copy, download, delete round trip", async () => {
    const key = `probe/${crypto.randomUUID()}/a.txt`;
    const copyKey = `probe/${crypto.randomUUID()}/b.txt`;

    expect(await headObject(key)).toBeNull(); // missing object is null, not an error

    const put = await fetch(await createUploadUrl(key, 5), { method: "PUT", body: "hello" });
    expect(put.status).toBe(200);
    expect(await headObject(key)).toEqual({ sizeBytes: 5 });

    await copyObject(key, copyKey);
    expect(await headObject(copyKey)).toEqual({ sizeBytes: 5 });

    const download = await fetch(await createDownloadUrl(copyKey));
    expect(await download.text()).toBe("hello");

    await deleteObject(key);
    await deleteObject(copyKey);
    await deleteObject(copyKey); // deleting twice is fine
    expect(await headObject(key)).toBeNull();
    expect(await headObject(copyKey)).toBeNull();
  });
});
