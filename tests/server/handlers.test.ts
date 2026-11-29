// Route handlers with in-memory deps: no Supabase, no Anthropic.
import { describe, expect, it, vi } from "vitest";
import type { RoomAnalyzer } from "@/lib/ai";
import { buildRoomAnalysis } from "@/lib/ai/provider";
import { handleCompanyAnalyze } from "@/lib/server/handlers/analyze";
import { handleCatalog } from "@/lib/server/handlers/catalog";
import { handleSubmitQuote, handleUploadPhotos, photoPath, UPLOAD_WINDOW_MS } from "@/lib/server/handlers/quotes";
import { signAnalysis } from "@/lib/server/signing";
import { sampleAnalysis } from "../helpers/analysis";
import { COMPANY_A, COMPANY_B, fakeDeps, PRODUCT_A, PRODUCT_A_INACTIVE, PRODUCT_B } from "../helpers/fake-repo";
import { makeImage, validOutput } from "../helpers/images";
import { validSubmission } from "../helpers/submission";

const json = async (res: Response) => ({ status: res.status, body: await res.json(), headers: res.headers });
const submit = (deps: ReturnType<typeof fakeDeps>["deps"], body: unknown, slug = "acme-floors", ip = "198.51.100.1") =>
  handleSubmitQuote(new Request("http://x/api/c/acme-floors/quotes", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": ip } }), slug, deps).then(json);
const jpeg = async () => new File([new Uint8Array(await makeImage({ width: 400, height: 300 }))], "p.jpg", { type: "image/jpeg" });

describe("GET catalog", () => {
  it("returns the company and only ACTIVE products with prices", async () => {
    const { deps } = fakeDeps();
    const { status, body } = await json(await handleCatalog("acme-floors", deps));
    expect(status).toBe(200);
    expect(body.company).toMatchObject({ slug: "acme-floors", name: "Acme Floors", wastePct: 0.1 });
    expect(body.products.map((p: { id: string }) => p.id)).toEqual([PRODUCT_A]);
    expect(body.products[0]).toMatchObject({ materialPricePerSqft: 5, installPricePerSqft: 3, sqftPerBox: 20 });
  });

  it("unknown, inactive or malformed slugs → friendly 404", async () => {
    const { deps, state } = fakeDeps();
    state.companies[1].active = false;
    for (const slug of ["nope-co", "beta-floors", "../etc"]) {
      const { status, body } = await json(await handleCatalog(slug, deps));
      expect(status).toBe(404);
      expect(body.error.message).toMatch(/couldn't find this flooring company/);
    }
  });
});

describe("POST analyze (company link)", () => {
  const analyzeRoom = vi.fn<RoomAnalyzer["analyzeRoom"]>(async (images) =>
    buildRoomAnalysis(images, validOutput(), { model: "claude-sonnet-5-5", promptId: "v3", promptVersion: "t", knownMeasurement: null, inputTokens: 1, outputTokens: 1, estimatedCostUsd: 0.02, durationMs: 1, attempts: 1 }),
  );
  const post = async (deps: ReturnType<typeof fakeDeps>["deps"], slug = "acme-floors", ip = "198.51.100.9") => {
    const form = new FormData();
    form.append("images", await jpeg());
    return json(await handleCompanyAnalyze(new Request("http://x", { method: "POST", body: form, headers: { "x-forwarded-for": ip } }), slug, deps));
  };

  it("returns the analysis plus a signature over its exact JSON; logs the cost", async () => {
    const { deps, state } = fakeDeps({ analyzer: { analyzeRoom } });
    const { status, body } = await post(deps);
    expect(status).toBe(200);
    expect(JSON.parse(body.analysisToken.json)).toEqual(body.analysis);
    expect(body.analysisToken.signature).toBe(signAnalysis(deps.env.signingSecret, COMPANY_A, body.analysisToken.json));
    expect(state.logs).toEqual([expect.objectContaining({ company_id: COMPANY_A, route: "company", ok: true, estimated_cost_usd: 0.02 })]);
  });

  it("company daily limit → 429 with Retry-After; the AI isn't called", async () => {
    analyzeRoom.mockClear();
    const { deps, state } = fakeDeps({ analyzer: { analyzeRoom } });
    state.companies[0].daily_analysis_limit = 2;
    expect((await post(deps, "acme-floors", "1.1.1.1")).status).toBe(200);
    expect((await post(deps, "acme-floors", "2.2.2.2")).status).toBe(200);
    const blocked = await post(deps, "acme-floors", "3.3.3.3");
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.message).toMatch(/today's limit for this company/);
    expect(Number(blocked.headers.get("Retry-After"))).toBe(8.5 * 3600); // 15:30 UTC → midnight
    expect(analyzeRoom).toHaveBeenCalledTimes(2);
    // Another company is unaffected.
    expect((await post(deps, "beta-floors", "3.3.3.3")).status).toBe(200);
  });

  it("unknown company → 404 before anything is counted", async () => {
    const { deps, state } = fakeDeps({ analyzer: { analyzeRoom } });
    expect((await post(deps, "nope-co")).status).toBe(404);
    expect(state.counters.size).toBe(0);
  });
});

describe("POST quote", () => {
  it("recomputes totals from the DATABASE price even if the browser sends fake prices and totals", async () => {
    const { deps, state } = fakeDeps();
    const body = validSubmission({ productId: PRODUCT_A, totals: { totalCost: 1 }, price: 0.01, product: { materialPricePerSqft: 0.01 } });
    const res = await submit(deps, body);
    expect(res.status).toBe(201);
    const q = state.quotes[0];
    expect(q.product).toMatchObject({ id: PRODUCT_A, materialPricePerSqft: 5, installPricePerSqft: 3 });
    // 12 × 10 = 120 sq ft; +10% = 132 → 7 boxes of 20 = 140 sq ft × $5 = $700; install 120 × $3 = $360.
    expect(q.totals).toMatchObject({ materialCost: { likely: 700 }, installCost: { likely: 360 }, totalCost: { likely: 1060 }, boxes: { likely: 7 } });
    expect(res.body).toEqual({
      quoteId: q.id,
      summary: { roomCount: 1, areaSqft: { low: 120, likely: 120, high: 120 }, totalCost: { low: 1060, likely: 1060, high: 1060 }, productName: "Test Oak", isSample: false },
      uploadToken: null,
      uploadExpiresAt: null,
      roomsAwaitingPhotos: [],
    });
  });

  it("later catalog price changes never alter a submitted quote", async () => {
    const { deps, state } = fakeDeps();
    await submit(deps, validSubmission());
    state.products[0].material_price_per_sqft = 50;
    expect(state.quotes[0].product).toMatchObject({ materialPricePerSqft: 5 });
    expect(state.quotes[0].totals).toMatchObject({ totalCost: { likely: 1060 } });
  });

  it("rejects an inactive product and another company's product", async () => {
    const { deps, state } = fakeDeps();
    for (const productId of [PRODUCT_A_INACTIVE, PRODUCT_B]) {
      const { status, body } = await submit(deps, validSubmission({ productId, submissionId: crypto.randomUUID() }));
      expect(status).toBe(400);
      expect(body.error.code).toBe("product_unavailable");
    }
    expect(state.quotes).toHaveLength(0);
  });

  it("honeypot: pretends success, stores nothing", async () => {
    const { deps, state } = fakeDeps();
    const { status } = await submit(deps, validSubmission({ website: "http://spam.example" }));
    expect(status).toBe(201);
    expect(state.quotes).toHaveLength(0);
    expect(state.counters.size).toBe(0);
  });

  it("signed analyses are accepted; edited or unsigned ones are rejected", async () => {
    const { deps, state } = fakeDeps();
    const analysisJson = JSON.stringify(sampleAnalysis());
    const signature = signAnalysis(deps.env.signingSecret, COMPANY_A, analysisJson);
    const room = (json: string, sig: string) => [{ name: "Photo room", walls: { longerFt: null, shorterFt: null }, analysis: { json, signature: sig }, photoCount: 0 }];

    const good = await submit(deps, validSubmission({ rooms: room(analysisJson, signature) }));
    expect(good.status).toBe(201);
    expect(state.quotes[0].totals).toMatchObject({ isRange: true, areaSqft: { likely: 120 } });

    const shrunk = analysisJson.replace('"likely":12', '"likely":2');
    expect(shrunk).not.toBe(analysisJson);
    const bad = await submit(deps, validSubmission({ submissionId: crypto.randomUUID(), rooms: room(shrunk, signature) }));
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatchObject({ code: "analysis_invalid" });
    expect(bad.body.error.message).toMatch(/"Photo room"/);

    const otherCompany = signAnalysis(deps.env.signingSecret, COMPANY_B, analysisJson);
    expect((await submit(deps, validSubmission({ submissionId: crypto.randomUUID(), rooms: room(analysisJson, otherCompany) }))).status).toBe(400);
  });

  it("a double-tapped submit returns the same quote", async () => {
    const { deps, state } = fakeDeps();
    const a = await submit(deps, validSubmission());
    const b = await submit(deps, validSubmission());
    expect(b.status).toBe(200);
    expect(b.body.quoteId).toBe(a.body.quoteId);
    expect(state.quotes).toHaveLength(1);
  });

  it("validation and rate limits", async () => {
    const { deps } = fakeDeps({ limits: { ipQuotesPerHour: 1 } });
    const missingContact = await submit(deps, validSubmission({ customer: { name: "Pat" } }));
    expect(missingContact.status).toBe(400);
    expect(missingContact.body.error.message).toMatch(/email address or a phone number/);
    const incomplete = await submit(deps, validSubmission({ rooms: [{ name: "Hall", walls: { longerFt: 9, shorterFt: null }, analysis: null, photoCount: 0 }] }));
    expect(incomplete.body.error).toMatchObject({ code: "room_incomplete" });
    expect(incomplete.body.error.message).toMatch(/"Hall" needs photos/);
    const third = await submit(deps, validSubmission({ submissionId: crypto.randomUUID() }));
    expect(third.status).toBe(429); // the incomplete one used this IP's single quote for the hour
    expect((await submit(deps, validSubmission({ submissionId: crypto.randomUUID() }), "acme-floors", "198.51.100.2")).status).toBe(201);
  });
});

describe("POST quote photos (one room per request)", () => {
  const withPhotos = () =>
    validSubmission({
      photoConsent: true,
      rooms: [
        { name: "Bedroom", walls: { longerFt: 12, shorterFt: 10 }, analysis: null, photoCount: 2 },
        { name: "Hall", walls: { longerFt: 9, shorterFt: 4 }, analysis: null, photoCount: 0 },
        { name: "Den", walls: { longerFt: 11, shorterFt: 10 }, analysis: null, photoCount: 1 },
      ],
    });
  const upload = async (deps: ReturnType<typeof fakeDeps>["deps"], quoteId: string, token: string, roomIndex: number, count: number, slug = "acme-floors") => {
    const form = new FormData();
    form.append("token", token);
    form.append("roomIndex", String(roomIndex));
    for (let i = 0; i < count; i++) form.append("images", await jpeg());
    return json(await handleUploadPhotos(new Request("http://x", { method: "POST", body: form }), slug, quoteId, deps));
  };

  it("creates the quote first, then uploads per room; status becomes complete when all arrive", async () => {
    const { deps, state } = fakeDeps();
    const created = await submit(deps, withPhotos());
    expect(created.body.roomsAwaitingPhotos).toEqual([0, 2]);
    expect(state.quotes[0].photos_status).toBe("uploading");
    expect(state.quotes[0].photo_consent_at).not.toBeNull();
    const { quoteId, uploadToken } = created.body;

    const r0 = await upload(deps, quoteId, uploadToken, 0, 2);
    expect(r0.body).toEqual({ uploaded: 2, photosStatus: "uploading" });
    const again = await upload(deps, quoteId, uploadToken, 0, 2); // retry is harmless
    expect(again.status).toBe(200);
    const r2 = await upload(deps, quoteId, uploadToken, 2, 1);
    expect(r2.body.photosStatus).toBe("complete");
    expect(state.quotes[0].photos_status).toBe("complete");
    expect([...state.stored.keys()].sort()).toEqual([photoPath(COMPANY_A, quoteId, 0, 0), photoPath(COMPANY_A, quoteId, 0, 1), photoPath(COMPANY_A, quoteId, 2, 0)].sort());
    expect(state.photos).toHaveLength(3);
  });

  it("rejects a bad token, an expired token, the wrong company, a room without photos and a count mismatch", async () => {
    const { deps, setNow } = fakeDeps();
    const { body } = await submit(deps, withPhotos());
    expect((await upload(deps, body.quoteId, "123.bad", 0, 2)).status).toBe(403);
    expect((await upload(deps, body.quoteId, body.uploadToken, 0, 2, "beta-floors")).status).toBe(404);
    expect((await upload(deps, body.quoteId, body.uploadToken, 1, 1)).body.error.code).toBe("invalid_room");
    expect((await upload(deps, body.quoteId, body.uploadToken, 0, 1)).body.error.code).toBe("photo_count_mismatch");
    setNow(new Date(new Date("2026-11-29T15:30:00Z").getTime() + UPLOAD_WINDOW_MS + 1000));
    const late = await upload(deps, body.quoteId, body.uploadToken, 0, 2);
    expect(late.status).toBe(410);
    expect(late.body.error.message).toMatch(/has your quote without these photos/);
  });
});
