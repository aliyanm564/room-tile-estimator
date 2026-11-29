import { describe, expect, it } from "vitest";
import { NO_AREA_EDITS } from "@/lib/estimate/merge";
import { priceQuote, productSnapshot, type PricingRoom } from "@/lib/quote/pricing";
import { productRow } from "../helpers/fake-repo";
import { sampleAnalysis } from "../helpers/analysis";

const measured = (name: string, longerFt: number, shorterFt: number): PricingRoom => ({
  name,
  walls: { longerFt, shorterFt },
  analysis: null,
  areaEdits: NO_AREA_EDITS,
});
const NOW = new Date("2026-11-29T12:00:00Z");

describe("quote pricing (server-side)", () => {
  it("boxes are rounded up ONCE on the quote total, not per room", () => {
    // 2 rooms of 10 × 9.5 = 95 sq ft each. +10% waste = 104.5 each, 209 total.
    // Per room: ceil(104.5/20) = 6 boxes each → 12. Once on the total: ceil(209/20) = 11.
    const p = productSnapshot(productRow({ sqft_per_box: 20, material_price_per_sqft: 5, install_price_per_sqft: null }), NOW);
    const r = priceQuote([measured("A", 10, 9.5), measured("B", 10, 9.5)], p, 0.1);
    if (!r.ok) throw new Error("expected ok");
    expect(r.totals.areaSqft).toEqual({ low: 190, likely: 190, high: 190 });
    expect(r.totals.sqftNeeded.likely).toBeCloseTo(209, 9);
    expect(r.totals.boxes).toEqual({ low: 11, likely: 11, high: 11 });
    expect(r.totals.materialCost.likely).toBeCloseTo(11 * 20 * 5, 9); // whole boxes × price
    expect(r.totals.installCost).toBeNull();
    expect(r.totals.totalCost).toEqual(r.totals.materialCost);
    expect(r.totals.isRange).toBe(false);
  });

  it("installation is charged on floor area WITHOUT waste", () => {
    const p = productSnapshot(productRow({ sqft_per_box: 20, material_price_per_sqft: 5, install_price_per_sqft: 3 }), NOW);
    const r = priceQuote([measured("A", 12, 10)], p, 0.1); // 120 sq ft; needed 132 → 7 boxes = 140 sq ft
    if (!r.ok) throw new Error("expected ok");
    expect(r.totals.materialCost.likely).toBeCloseTo(700, 9);
    expect(r.totals.installCost!.likely).toBeCloseTo(360, 9); // 120 × $3, not 132 × $3
    expect(r.totals.totalCost.likely).toBeCloseTo(1060, 9);
  });

  it("sold by the sq ft: no boxes, material on exactly the sq ft needed", () => {
    const p = productSnapshot(productRow({ type: "carpet", sqft_per_box: null, material_price_per_sqft: 4, install_price_per_sqft: 2 }), NOW);
    const r = priceQuote([measured("A", 12, 10)], p, 0.05);
    if (!r.ok) throw new Error("expected ok");
    expect(r.totals.boxes).toBeNull();
    expect(r.totals.purchasedSqft.likely).toBeCloseTo(126, 9);
    expect(r.totals.materialCost.likely).toBeCloseTo(504, 9);
    expect(r.totals.installCost!.likely).toBeCloseTo(240, 9);
  });

  it("uses the company's waste % and carries AI ranges through (low ≤ likely ≤ high)", () => {
    const p = productSnapshot(productRow(), NOW);
    const r = priceQuote([{ name: "Photo room", walls: { longerFt: null, shorterFt: null }, analysis: sampleAnalysis(), areaEdits: NO_AREA_EDITS }], p, 0.15);
    if (!r.ok) throw new Error("expected ok");
    expect(r.totals.wastePct).toBe(0.15);
    expect(r.totals.isRange).toBe(true);
    for (const k of ["areaSqft", "sqftNeeded", "boxes", "materialCost", "installCost", "totalCost"] as const) {
      const v = r.totals[k]!;
      expect(v.low).toBeLessThanOrEqual(v.likely);
      expect(v.likely).toBeLessThanOrEqual(v.high);
    }
    expect(r.totals.areaSqft.likely).toBeCloseTo(120, 9);
    expect(r.rooms[0].confidence).toBe(sampleAnalysis().confidence); // the AI's confidence is kept
  });

  it("a room without enough information is reported by name; nothing is priced", () => {
    const p = productSnapshot(productRow(), NOW);
    const r = priceQuote([measured("Kitchen", 12, 10), { name: "Hall", walls: { longerFt: 9, shorterFt: null }, analysis: null, areaEdits: NO_AREA_EDITS }], p, 0.1);
    expect(r).toEqual({ ok: false, problems: [{ roomIndex: 1, roomName: "Hall", status: "needs_photos", message: '"Hall" needs photos or the other wall measurement.' }] });
  });

  it("the product snapshot is a frozen copy: changing the catalog row later doesn't change it", () => {
    const row = productRow({ material_price_per_sqft: 5, install_price_per_sqft: 3 });
    const snap = productSnapshot(row, NOW);
    row.material_price_per_sqft = 99;
    row.install_price_per_sqft = 99;
    row.name = "Renamed";
    expect(snap).toMatchObject({ name: "Test Oak", materialPricePerSqft: 5, installPricePerSqft: 3, capturedAt: "2026-11-29T12:00:00.000Z" });
  });
});
