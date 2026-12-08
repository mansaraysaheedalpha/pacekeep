import { GetObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { signAssetDownload, signAssetUpload, verifyAssetUpload } from "@/lib/marketing/assets/r2";

vi.mock("server-only", () => ({}));

const bucket = "private-test";
const asset = { objectKey: "marketing/workspace-a/file-a", name: "ZZ Photo.png", contentType: "image/png", sizeBytes: 8 };
const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
function client() {
  return new S3Client({
    endpoint: "https://example.invalid", region: "auto", forcePathStyle: true,
    credentials: { accessKeyId: "test", secretAccessKey: "test" }, requestChecksumCalculation: "WHEN_REQUIRED",
  });
}

function mockStorage() {
  const s3 = client();
  const send = vi.fn<(command: HeadObjectCommand | GetObjectCommand) => Promise<unknown>>();
  Object.defineProperty(s3, "send", { value: send });
  return { storage: { client: s3, bucket }, send };
}

describe("R2 asset requests", () => {
  it("signs the browser's exact type, length and write-once headers", async () => {
    const url = new URL(await signAssetUpload({ client: client(), bucket }, asset));
    expect(url.pathname).toBe(`/${bucket}/${asset.objectKey}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    expect(url.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toEqual([
      "cache-control", "content-disposition", "content-length", "content-type", "host", "if-none-match",
    ]);
    expect(url.searchParams.has("x-amz-checksum-crc32")).toBe(false);
  });

  it("signs an expiring GET for the private object", async () => {
    const url = new URL(await signAssetDownload({ client: client(), bucket }, asset.objectKey));
    expect(url.pathname).toBe(`/${bucket}/${asset.objectKey}`);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  });

  it.each([
    { ContentLength: 9, ContentType: "image/png" },
    { ContentLength: 8, ContentType: "image/jpeg" },
  ])("rejects mismatched storage metadata (%o)", async (metadata) => {
    const { storage, send } = mockStorage();
    send.mockResolvedValueOnce({ ...metadata, ETag: "etag" });
    expect(await verifyAssetUpload(storage, asset)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toBeInstanceOf(HeadObjectCommand);
  });

  it.each([[png, true], [new Uint8Array(8), false]])("compares bounded object bytes against the declared type", async (bytes, expected) => {
    const { storage, send } = mockStorage();
    send
      .mockImplementationOnce(async () => ({ ContentLength: 8, ContentType: "image/png", ETag: "etag" }))
      .mockImplementationOnce(async () => ({ ContentLength: 8, Body: { transformToByteArray: async () => bytes } }));
    expect(await verifyAssetUpload(storage, asset)).toBe(expected);
    const probe = send.mock.calls[1][0];
    expect(probe).toBeInstanceOf(GetObjectCommand);
    expect(probe.input).toMatchObject({ Range: "bytes=0-7", IfMatch: "etag" });
  });
});
