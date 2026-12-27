import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishLinkedInPost, uploadLinkedInImage, uploadLinkedInVideo, waitForLinkedInVideo } from "@/lib/marketing/linkedin/client";

vi.mock("server-only", () => ({}));

const urn = "urn:li:image:C4E10AQFoyyAjHPMQuQ";
const uploadUrl = "https://www.linkedin.com/dms-uploads/abc/uploaded-image/0?ca=1";
const fetchMock = vi.fn();
const started = (url = uploadUrl) => Response.json({ value: { image: urn, uploadUrl: url } });
const upload = () => uploadLinkedInImage("123", "token", new Uint8Array([1, 2]), "image/png");

beforeEach(() => { vi.useFakeTimers(); fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("LinkedIn image upload", () => {
  it("sends the file, then waits until LinkedIn has processed it", async () => {
    fetchMock.mockResolvedValueOnce(started()).mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ status: "PROCESSING" })).mockResolvedValueOnce(Response.json({ status: "AVAILABLE" }));
    const result = upload();
    await vi.runAllTimersAsync();
    expect(await result).toBe(urn);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ initializeUploadRequest: { owner: "urn:li:organization:123" } });
    expect(fetchMock.mock.calls[1]).toEqual([uploadUrl, expect.objectContaining({ method: "PUT", body: new Uint8Array([1, 2]) })]);
    expect(fetchMock.mock.calls[2][0]).toBe(`https://api.linkedin.com/rest/images/${encodeURIComponent(urn)}`);
  });

  it.each(["https://evil.example/upload", "https://notlinkedin.com/upload", "http://www.linkedin.com/upload"])(
    "never sends the access token to %s", async (url) => {
      fetchMock.mockResolvedValueOnce(started(url));
      await expect(upload()).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

  it("stops when processing fails or takes too long", async () => {
    fetchMock.mockResolvedValueOnce(started()).mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockResolvedValueOnce(Response.json({ status: "PROCESSING_FAILED" }));
    await expect(upload()).rejects.toThrow("could not prepare");

    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce(started()).mockResolvedValueOnce(new Response(null, { status: 201 }))
      .mockImplementation(async () => Response.json({ status: "PROCESSING" }));
    const slow = expect(upload()).rejects.toThrow("could not prepare");
    await vi.runAllTimersAsync();
    await slow;
  });
});

describe("LinkedIn video upload", () => {
  const video = "urn:li:video:C5505AQH-oV1qvnFtKA";
  const part = (firstByte: number, lastByte: number, host = "www.linkedin.com") => ({ uploadUrl: `https://${host}/dms-uploads/${firstByte}`, firstByte, lastByte });
  const begin = (uploadInstructions: unknown[]) => Response.json({ value: { video, uploadToken: "session", uploadInstructions } });
  const readPart = vi.fn(async (first: number, last: number) => new Uint8Array(last - first + 1));
  beforeEach(() => readPart.mockClear());

  it("sends each part without the access token and finishes with the part ids in order", async () => {
    let failures = 1;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("initializeUpload")) return begin([part(0, 3), part(4, 7), part(8, 9)]);
      if (url.endsWith("finalizeUpload")) return new Response(null, { status: 200 });
      if (url.endsWith("/4") && failures-- > 0) return new Response(null, { status: 500 });
      return new Response(null, { status: 200, headers: { etag: `/id${url.slice(url.lastIndexOf("/"))}.bin` } });
    });
    expect(await uploadLinkedInVideo("123", "token", 10, readPart)).toBe(video);
    expect(readPart.mock.calls).toEqual([[0, 3], [4, 7], [8, 9]]);
    const puts = fetchMock.mock.calls.filter(([, init]) => init.method === "PUT");
    expect(puts).toHaveLength(4);
    for (const [, init] of puts) expect(init.headers).toEqual({ "Content-Type": "application/octet-stream" });
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1].body)).toEqual({ finalizeUploadRequest: {
      video, uploadToken: "session", uploadedPartIds: ["/id/0.bin", "/id/4.bin", "/id/8.bin"],
    } });
  });

  it.each([
    ["another host", [part(0, 9, "evil.example")]], ["a gap", [part(0, 3), part(5, 9)]], ["a missing end", [part(0, 8)]],
  ])("sends no file data when LinkedIn's instructions have %s", async (_, instructions) => {
    fetchMock.mockResolvedValueOnce(begin(instructions));
    await expect(uploadLinkedInVideo("123", "token", 10, readPart)).rejects.toThrow();
    expect(readPart).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not finish the upload when a part keeps failing", async () => {
    fetchMock.mockResolvedValueOnce(begin([part(0, 9)])).mockImplementation(async () => new Response(null, { status: 500 }));
    await expect(uploadLinkedInVideo("123", "token", 10, readPart)).rejects.toThrow("did not accept");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([["AVAILABLE", "ready"], ["PROCESSING_FAILED", "failed"], ["PROCESSING", "processing"]])(
    "reports %s as %s", async (status, expected) => {
      fetchMock.mockImplementation(async () => Response.json({ status }));
      const result = waitForLinkedInVideo(video, "token");
      await vi.runAllTimersAsync();
      expect(await result).toBe(expected);
      expect(fetchMock.mock.calls[0][0]).toBe(`https://api.linkedin.com/rest/videos/${encodeURIComponent(video)}`);
    });
});

describe("LinkedIn posts", () => {
  it("attaches the image only when there is one", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:42" } }));
    expect(await publishLinkedInPost("123", "token", "Hello", urn)).toBe("urn:li:share:42");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).content).toEqual({ media: { id: urn } });
    await publishLinkedInPost("123", "token", "Hello");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty("content");
  });
});
