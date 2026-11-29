// The customer flow end to end against the dev project (fake analyzer: never calls Anthropic):
// analyze → submit → upload photos → the quote is in the company's inbox with the right totals,
// rooms and photos. Uses the same client-side helpers (quoteRooms, offers) the browser uses.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RoomAnalyzer } from "@/lib/ai";
import { buildRoomAnalysis } from "@/lib/ai/provider";
import { emptyDraft, emptyRoom, type Draft, type DraftRoom } from "@/lib/customer/draft";
import { inputsKey, quoteRooms, setAdjust, setRoomAnalysis } from "@/lib/customer/flow";
import { offers } from "@/lib/customer/pricing";
import { getQuote, listQuotes, quotePhotoUrls } from "@/lib/dashboard/data";
import { handleCompanyAnalyze } from "@/lib/server/handlers/analyze";
import { handleCatalog, type PublicCatalog } from "@/lib/server/handlers/catalog";
import { handleSubmitQuote, handleUploadPhotos, type QuoteCreatedResponse } from "@/lib/server/handlers/quotes";
import { handleSampleHome, type SampleHomeResponse } from "@/lib/server/handlers/sample-home";
import { makeImage, r, sec, validOutput } from "../helpers/images";
import { adminDb, createTestCompany, createTestMember, createTestProduct, integrationDeps, sweepTestData } from "./helpers";

const db = adminDb();
let A: { id: string; slug: string }, B: { id: string; slug: string };
let owner: SupabaseClient;
let visible: string, hidden: string;

const analyzer: RoomAnalyzer = {
  analyzeRoom: async (images) =>
    buildRoomAnalysis(images, validOutput({ sections: [sec(r(11, 12, 13), r(9, 10, 11))] }), {
      model: "claude-sonnet-5-5",
      promptId: "v3",
      promptVersion: "it",
      knownMeasurement: null,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      durationMs: 0,
      attempts: 1,
    }),
};
const photo = async (name: string) => new File([new Uint8Array(await makeImage({ width: 640, height: 480 }))], name, { type: "image/jpeg" });

beforeAll(async () => {
  A = await createTestCompany(db, { waste_pct: 0.1, contact_phone: "555-0100" });
  B = await createTestCompany(db);
  visible = await createTestProduct(db, A.id, { name: "Visible Oak", sqft_per_box: 20, material_price_per_sqft: 5, install_price_per_sqft: 3 });
  hidden = await createTestProduct(db, A.id, { name: "Hidden Oak", active: false });
  await createTestProduct(db, B.id);
  owner = (await createTestMember(db, A.id)).client;
});
afterAll(async () => {
  await sweepTestData();
});

describe("customer flow (real database)", () => {
  it("analyze → submit → upload photos → the quote is in the company's inbox with correct totals, rooms and photos", async () => {
    const deps = integrationDeps(analyzer);
    const catalog = (await (await handleCatalog(A.slug, deps)).json()) as PublicCatalog;
    expect(catalog.products.map((p) => p.name)).toEqual(["Visible Oak"]); // hidden one isn't offered

    // 1. Analyze a room from 2 photos (the server signs the result for company A).
    const form = new FormData();
    form.append("images", await photo("a.jpg"));
    form.append("images", await photo("b.jpg"));
    const analyzed = await (await handleCompanyAnalyze(new Request("http://x", { method: "POST", body: form, headers: { "x-forwarded-for": "198.51.100.200" } }), A.slug, deps)).json();
    expect(analyzed.analysisToken.signature).toBeTruthy();

    // 2. The browser's draft: one photo room (+ a closet added on the results screen) and one measured room.
    let bedroom: DraftRoom = { ...emptyRoom("r1", "Bedroom"), photos: [{ id: "p1", name: "a.jpg", lensHint: null }, { id: "p2", name: "b.jpg", lensHint: null }] };
    bedroom = setRoomAnalysis(bedroom, analyzed.analysisToken.json, analyzed.analysisToken.signature, inputsKey(bedroom));
    bedroom = setAdjust(bedroom, null, { ai: {}, manualClosets: [{ id: "c1", label: "Closet", widthFt: 5, depthFt: 2 }] });
    const hall = { ...emptyRoom("r2", "Hallway"), walls: { longerFt: 12, shorterFt: 4 } };
    const draft: Draft = { ...emptyDraft(), rooms: [bedroom, hall], productId: visible };
    const shown = offers(draft, catalog.products, catalog.company.wastePct)![0].totals;

    // 3. Submit (prices are never sent).
    const res = await handleSubmitQuote(
      new Request("http://x", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.200" },
        body: JSON.stringify({ submissionId: crypto.randomUUID(), customer: { name: "Integration Customer", email: "ic@example.com" }, message: "Hi", productId: visible, rooms: quoteRooms(draft), photoConsent: true, website: "" }),
      }),
      A.slug,
      deps,
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as QuoteCreatedResponse;
    expect(created.summary.totalCost).toEqual(shown.totalCost); // what was shown = what was saved
    expect(created.roomsAwaitingPhotos).toEqual([0]);

    // 4. Upload the room's photos with the token.
    const up = new FormData();
    up.append("token", created.uploadToken!);
    up.append("roomIndex", "0");
    up.append("images", await photo("a.jpg"));
    up.append("images", await photo("b.jpg"));
    const upRes = await handleUploadPhotos(new Request("http://x", { method: "POST", body: up }), A.slug, created.quoteId, deps);
    expect(await upRes.json()).toEqual({ uploaded: 2, photosStatus: "complete" });

    // 5. The company sees it (with its own session, through RLS).
    const inbox = await listQuotes(owner, A.id, "new");
    const row = inbox.find((q) => q.id === created.quoteId)!;
    expect(row).toMatchObject({ customer_name: "Integration Customer", room_count: 2, product_name: "Visible Oak", photos_status: "complete" });
    expect(Number(row.total_likely)).toBeCloseTo(shown.totalCost.likely, 6);
    const q = await getQuote(owner, A.id, created.quoteId);
    expect((q!.rooms as { name: string }[]).map((x) => x.name)).toEqual(["Bedroom", "Hallway"]);
    expect(q!.totals).toEqual(shown);
    const photos = await quotePhotoUrls(owner, A.id, created.quoteId);
    expect(photos).toHaveLength(2);
    expect((await fetch(photos[0].url)).status).toBe(200);
  });

  it("a hidden product is rejected", async () => {
    const res = await handleSubmitQuote(
      new Request("http://x", {
        method: "POST",
        body: JSON.stringify({ submissionId: crypto.randomUUID(), customer: { name: "X", phone: "555-0101" }, productId: hidden, rooms: [{ name: "Hall", walls: { longerFt: 10, shorterFt: 4 }, analysis: null, photoCount: 0 }], photoConsent: false }),
      }),
      A.slug,
      integrationDeps(),
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe("product_unavailable");
  });

  it("sample home: works for the demo company (labelled sample) and is refused for another", async () => {
    const deps = integrationDeps();
    const sample = await handleSampleHome(A.slug, deps, A.slug); // A plays the demo company
    expect(sample.status).toBe(200);
    const body = (await sample.json()) as SampleHomeResponse;
    expect((await handleSampleHome(B.slug, deps, A.slug)).status).toBe(404);

    const rooms = body.rooms.map((sr, i) => {
      const room = { ...emptyRoom(`s${i}`, sr.name), walls: sr.walls };
      return sr.analysisToken ? setRoomAnalysis(room, sr.analysisToken.json, sr.analysisToken.signature, inputsKey(room)) : room;
    });
    const res = await handleSubmitQuote(
      new Request("http://x", {
        method: "POST",
        headers: { "x-forwarded-for": "198.51.100.201" },
        body: JSON.stringify({ submissionId: crypto.randomUUID(), customer: { name: "Sample Visitor", phone: "555-0102" }, productId: visible, rooms: quoteRooms({ ...emptyDraft(), rooms }), photoConsent: false }),
      }),
      A.slug,
      deps,
    );
    expect(res.status).toBe(201);
    const created = (await res.json()) as QuoteCreatedResponse;
    expect(created.summary.isSample).toBe(true);
    const row = (await listQuotes(owner, A.id, null)).find((q) => q.id === created.quoteId)!;
    expect(row.is_sample).toBe(true);
  });
});
