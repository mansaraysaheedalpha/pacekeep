import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publishLinkedInPost, uploadLinkedInImage } from "@/lib/marketing/linkedin/client";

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

describe("LinkedIn posts", () => {
  it("attaches the image only when there is one", async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 201, headers: { "x-restli-id": "urn:li:share:42" } }));
    expect(await publishLinkedInPost("123", "token", "Hello", urn)).toBe("urn:li:share:42");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).content).toEqual({ media: { id: urn } });
    await publishLinkedInPost("123", "token", "Hello");
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty("content");
  });
});
