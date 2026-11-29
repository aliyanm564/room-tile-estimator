// Rate limits against the real Postgres function (fake analyzer; never calls Anthropic).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RoomAnalyzer } from "@/lib/ai";
import { buildRoomAnalysis } from "@/lib/ai/provider";
import { handleCompanyAnalyze } from "@/lib/server/handlers/analyze";
import { makeImage, validOutput } from "../helpers/images";
import { adminDb, createTestCompany, integrationDeps, sweepTestData } from "./helpers";

const db = adminDb();
let C: { id: string; slug: string };
const analyzeRoom = vi.fn<RoomAnalyzer["analyzeRoom"]>(async (images) =>
  buildRoomAnalysis(images, validOutput(), { model: "claude-sonnet-5-5", promptId: "v3", promptVersion: "it", knownMeasurement: null, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0, durationMs: 0, attempts: 1 }),
);

beforeAll(async () => {
  C = await createTestCompany(db, { daily_analysis_limit: 2 });
});
afterAll(async () => {
  await sweepTestData();
});

describe("analysis rate limits (real database)", () => {
  it("the company's daily limit triggers on the 3rd analysis; the analyzer isn't called when blocked", async () => {
    const deps = integrationDeps({ analyzeRoom });
    const post = async (ip: string) => {
      const form = new FormData();
      form.append("images", new File([new Uint8Array(await makeImage())], "p.jpg", { type: "image/jpeg" }));
      return handleCompanyAnalyze(new Request("http://x", { method: "POST", body: form, headers: { "x-forwarded-for": ip } }), C.slug, deps);
    };
    expect((await post("192.0.2.1")).status).toBe(200);
    expect((await post("192.0.2.2")).status).toBe(200);
    const blocked = await post("192.0.2.3");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(analyzeRoom).toHaveBeenCalledTimes(2);
    const { data: logs } = await db.from("analysis_log").select("ok, route").eq("company_id", C.id);
    expect(logs).toHaveLength(2);
  });

  it("the per-IP hourly limit triggers", async () => {
    const deps = integrationDeps({ analyzeRoom }, { ipAnalysesPerHour: 1 });
    const other = await createTestCompany(db);
    const post = async () => {
      const form = new FormData();
      form.append("images", new File([new Uint8Array(await makeImage())], "p.jpg", { type: "image/jpeg" }));
      return handleCompanyAnalyze(new Request("http://x", { method: "POST", body: form, headers: { "x-forwarded-for": "192.0.2.50" } }), other.slug, deps);
    };
    expect((await post()).status).toBe(200);
    expect((await post()).status).toBe(429);
  });
});
