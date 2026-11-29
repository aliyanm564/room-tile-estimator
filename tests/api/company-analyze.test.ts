import { beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisError, type RoomAnalyzer } from "@/lib/ai";
import { buildRoomAnalysis } from "@/lib/ai/provider";
import { MAX_FILE_BYTES } from "@/lib/images/preprocess";
import { fakeDeps } from "../helpers/fake-repo";
import { makeImage, validOutput } from "../helpers/images";

const analyzeRoom = vi.fn<RoomAnalyzer["analyzeRoom"]>();
let current = fakeDeps({ analyzer: { analyzeRoom } });

// The route gets in-memory deps: no Supabase, no Anthropic.
vi.mock("@/lib/server/deps", () => ({ getServerDeps: () => current.deps }));

const { POST: analyzePost } = await import("@/app/api/c/[slug]/analyze/route");
const POST = (req: Request) => analyzePost(req, { params: Promise.resolve({ slug: "acme-floors" }) });

const meta = { model: "claude-sonnet-5-5" as const, promptId: "v2", promptVersion: "test", knownMeasurement: null, inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0, durationMs: 1, attempts: 1 };

async function post(fields: Record<string, string | File | File[]>, ip = "203.0.113.7") {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    for (const item of Array.isArray(v) ? v : [v]) form.append(k, item);
  }
  const res = await POST(new Request("http://localhost/api/c/acme-floors/analyze", { method: "POST", body: form, headers: { "x-forwarded-for": ip } }));
  const json = await res.json();
  // Successful responses are { analysis, analysisToken }; the assertions below look at the analysis.
  return { status: res.status, body: json.analysis ?? json, headers: res.headers };
}

const photo = async (name = "room.jpg", opts = {}) =>
  new File([new Uint8Array(await makeImage({ width: 400, height: 300, ...opts }))], name, { type: "image/jpeg" });

beforeEach(() => {
  current = fakeDeps({ analyzer: { analyzeRoom } });
  analyzeRoom.mockReset();
  analyzeRoom.mockImplementation(async (images) => buildRoomAnalysis(images, validOutput(), meta));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/c/[slug]/analyze (validation, errors, limits)", () => {
  it("returns the analysis for valid photos, passing room name and known measurement", async () => {
    const { status, body } = await post({
      images: [await photo("a.jpg", { focal35: 26 }), await photo("b.jpg", { focal35: 13 })],
      roomName: "  Main bedroom ",
      knownMeasurement: JSON.stringify({ valueFt: 14, which: "longest" }),
    });
    expect(status).toBe(200);
    expect(body.roomType).toBe("bedroom");
    expect(body.photos.map((p: { lens: string }) => p.lens)).toEqual(["standard", "ultra_wide"]);
    expect(body.issues[0]).toMatchObject({ code: "ultra_wide_lens", photoIndex: 2, source: "app" });
    const [images, options] = analyzeRoom.mock.calls[0];
    expect(images).toHaveLength(2);
    expect(images[0].mediaType).toBe("image/jpeg");
    expect(options).toEqual({ roomName: "Main bedroom", knownMeasurement: { valueFt: 14, which: "longest" } });
  });

  it("uses browser lens hints for photos shrunk without EXIF; ignores misaligned hints", async () => {
    const { body } = await post({
      images: [await photo("a.jpg"), await photo("b.jpg")], // no lens EXIF (as after client shrinking)
      lensHints: JSON.stringify([{ focalLength35mm: 13, lensModel: null }, null]),
    });
    expect(body.photos.map((p: { lens: string }) => p.lens)).toEqual(["ultra_wide", "unknown"]);
    expect(body.issues[0]).toMatchObject({ code: "ultra_wide_lens", photoIndex: 1 });

    const misaligned = await post({ images: [await photo("a.jpg")], lensHints: JSON.stringify([null, { focalLength35mm: 13, lensModel: null }]) });
    expect(misaligned.status).toBe(200);
    expect(misaligned.body.photos[0].lens).toBe("unknown");
    const garbage = await post({ images: [await photo("a.jpg")], lensHints: "not json" });
    expect(garbage.status).toBe(200);
  });

  it("400 when no photos are sent", async () => {
    const { status, body } = await post({ roomName: "Kitchen" });
    expect(status).toBe(400);
    expect(body.error).toEqual({ code: "no_images", message: "Add at least one photo of the room." });
    expect(analyzeRoom).not.toHaveBeenCalled();
  });

  it("413 for more than 6 photos", async () => {
    const p = await photo();
    const { status, body } = await post({ images: Array(7).fill(p) });
    expect(status).toBe(413);
    expect(body.error.code).toBe("too_many_images");
  });

  it("413 for a file over 20MB", async () => {
    const huge = new File([new Uint8Array(MAX_FILE_BYTES + 1)], "huge.jpg", { type: "image/jpeg" });
    const { status, body } = await post({ images: huge });
    expect(status).toBe(413);
    expect(body.error.message).toMatch(/"huge\.jpg"/);
  });

  it("415 for an unsupported file type", async () => {
    const gif = new File([new Uint8Array(await makeImage({ format: "gif" }))], "anim.gif", { type: "image/gif" });
    const { status, body } = await post({ images: gif });
    expect(status).toBe(415);
    expect(body.error.code).toBe("unsupported_format");
  });

  it("400 for a malformed known measurement", async () => {
    const { status, body } = await post({ images: await photo(), knownMeasurement: '{"valueFt": -3}' });
    expect(status).toBe(400);
    expect(body.error.code).toBe("invalid_known_measurement");
  });

  it("400 for a non-multipart body", async () => {
    const res = await POST(new Request("http://localhost/api/c/acme-floors/analyze", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("invalid_request");
  });

  it("provider errors → friendly message and status; internal detail is not leaked", async () => {
    analyzeRoom.mockRejectedValueOnce(
      new AnalysisError("rate_limited", "The photo analyzer is busy. Please try again in a minute.", 429, "RateLimitError: org_123 exceeded 50 RPM"),
    );
    const { status, body } = await post({ images: await photo() });
    expect(status).toBe(429);
    expect(body).toEqual({ error: { code: "rate_limited", message: "The photo analyzer is busy. Please try again in a minute." } });
    expect(JSON.stringify(body)).not.toMatch(/org_123/);
  });

  it("unexpected errors → generic 500 with no internals", async () => {
    analyzeRoom.mockRejectedValueOnce(new Error("TypeError at /Users/x/secret.ts: sk-ant-api-key"));
    const { status, body } = await post({ images: await photo() });
    expect(status).toBe(500);
    expect(body.error.code).toBe("internal_error");
    expect(JSON.stringify(body)).not.toMatch(/sk-ant|secret|TypeError/);
  });

  it("rate limits: per IP per hour, then global per day; blocked requests never reach the AI", async () => {
    current = fakeDeps({ analyzer: { analyzeRoom }, limits: { ipAnalysesPerHour: 2, globalAnalysesPerDay: 3 } });
    current.state.companies[0].daily_analysis_limit = 100; // so the global limit is the one that trips
    const p = await photo();
    expect((await post({ images: p }, "1.1.1.1")).status).toBe(200);
    expect((await post({ images: p }, "1.1.1.1")).status).toBe(200);
    const ipBlocked = await post({ images: p }, "1.1.1.1");
    expect(ipBlocked.status).toBe(429);
    expect(ipBlocked.body.error.code).toBe("rate_limited");
    expect(ipBlocked.body.error.message).toMatch(/last hour.*try again in about 30 minutes/); // clock is 15:30 UTC
    expect(ipBlocked.headers.get("Retry-After")).toBe("1800");

    expect((await post({ images: p }, "2.2.2.2")).status).toBe(200); // 3rd for the day overall
    const globalBlocked = await post({ images: p }, "3.3.3.3");
    expect(globalBlocked.status).toBe(429);
    expect(globalBlocked.body.error.message).toMatch(/rest of today/);
    expect(analyzeRoom).toHaveBeenCalledTimes(3);
    expect(current.state.logs.map((l) => [l.route, l.ok])).toEqual([["company", true], ["company", true], ["company", true]]);
  });

  it("invalid uploads don't use up the rate limit", async () => {
    current = fakeDeps({ analyzer: { analyzeRoom }, limits: { ipAnalysesPerHour: 1 } });
    expect((await post({ roomName: "no photos" })).status).toBe(400);
    expect((await post({ images: await photo() })).status).toBe(200);
  });
});
