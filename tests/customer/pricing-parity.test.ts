// What the customer sees must match what the server saves for the same inputs.
import { describe, expect, it } from "vitest";
import { emptyDraft, emptyRoom, type Draft, type DraftRoom } from "@/lib/customer/draft";
import { inputsKey, quoteRooms, setAdjust, setRoomAnalysis } from "@/lib/customer/flow";
import { offers } from "@/lib/customer/pricing";
import { toPublicCatalog } from "@/lib/server/handlers/catalog";
import { handleSubmitQuote } from "@/lib/server/handlers/quotes";
import { signAnalysis } from "@/lib/server/signing";
import { sampleAnalysis } from "../helpers/analysis";
import { COMPANY_A, fakeDeps, PRODUCT_A, productRow } from "../helpers/fake-repo";

describe("on-screen prices = server recomputation", () => {
  it.each([
    ["boxed with installation", {}],
    ["sold by the sq ft, no installation", { sqft_per_box: null, install_price_per_sqft: null, type: "carpet" as const }],
  ])("%s", async (_label, over) => {
    const { deps, state } = fakeDeps();
    state.companies[0].waste_pct = 0.12;
    Object.assign(state.products[0], over);
    const json = JSON.stringify(sampleAnalysis());
    let photoRoom: DraftRoom = { ...emptyRoom("r1", "Bedroom"), walls: { longerFt: null, shorterFt: 10 } };
    photoRoom = setRoomAnalysis(photoRoom, json, signAnalysis(deps.env.signingSecret, COMPANY_A, json), inputsKey(photoRoom));
    const measured = setAdjust({ ...emptyRoom("r2", "Living room"), walls: { longerFt: 16, shorterFt: 13.5 } }, null, { ai: {}, manualClosets: [{ id: "c", label: "Coat closet", widthFt: 3, depthFt: 2 }] });
    const draft: Draft = { ...emptyDraft(), rooms: [photoRoom, measured], productId: PRODUCT_A };

    const catalog = toPublicCatalog(state.companies[0], state.products.filter((p) => p.company_id === COMPANY_A && p.active), deps.env.url);
    const shown = offers(draft, catalog.products, catalog.company.wastePct)!.find((o) => o.product.id === PRODUCT_A)!.totals;

    const res = await handleSubmitQuote(
      new Request("http://x", {
        method: "POST",
        body: JSON.stringify({ submissionId: crypto.randomUUID(), customer: { name: "Pat", email: "pat@example.com" }, productId: PRODUCT_A, rooms: quoteRooms(draft), photoConsent: false }),
      }),
      "acme-floors",
      deps,
    );
    expect(res.status).toBe(201);
    const saved = state.quotes[0].totals as typeof shown;
    expect(saved).toEqual(shown);
    expect((await res.json()).summary.totalCost).toEqual(shown.totalCost);
    expect(productRow().id).toBe(PRODUCT_A);
  });
});
