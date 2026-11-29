// On-screen prices for each product, from the company catalog (GET /api/c/<slug>/catalog) and the
// company's waste %, using the SAME pricing code the server runs on submit. The server stays the
// source of truth: it recomputes from the database when the quote is sent.
import { buildEstimate, type Estimate } from "@/lib/estimate/merge";
import { priceQuote, type ProductSnapshot, type QuoteTotals } from "@/lib/quote/pricing";
import type { PublicProduct } from "@/lib/server/handlers/catalog";
import type { FlooringProduct } from "@/types";
import type { Draft, DraftRoom } from "./draft";
import { effectiveWalls, parsedAnalysis, pricingRooms, roomState } from "./flow";

export function snapshotOf(p: PublicProduct): ProductSnapshot {
  return {
    id: p.id,
    name: p.name,
    type: p.type,
    sizeLabel: p.sizeLabel,
    sqftPerBox: p.sqftPerBox,
    materialPricePerSqft: p.materialPricePerSqft,
    installPricePerSqft: p.installPricePerSqft,
    currency: "CAD",
    capturedAt: new Date(0).toISOString(),
  };
}

export interface ProductOffer {
  product: PublicProduct;
  totals: QuoteTotals;
}

/** Every product priced for the whole home, cheapest (likely total) first. Null if rooms aren't ready. */
export function offers(d: Draft, products: PublicProduct[], wastePct: number): ProductOffer[] | null {
  const rooms = pricingRooms(d);
  const out: ProductOffer[] = [];
  for (const product of products) {
    const r = priceQuote(rooms, snapshotOf(product), wastePct);
    if (!r.ok) return null;
    out.push({ product, totals: r.totals });
  }
  return out.sort((a, b) => a.totals.totalCost.likely - b.totals.totalCost.likely || a.product.name.localeCompare(b.product.name));
}

const AREA_PRODUCT: FlooringProduct = {
  id: "area",
  name: "area",
  category: "hardwood",
  construction: "solid",
  plankWidthIn: 1,
  plankLengthIn: null,
  randomLengths: true,
  sqftPerBox: null,
  pricePerSqft: 1,
  currency: "CAD",
  source: "placeholder",
  sourceUrl: null,
  lastChecked: null,
  verified: false,
};

/** One room's merged estimate (sizes, closets, confidence), for the results screen. */
export function roomEstimate(room: DraftRoom): Estimate | null {
  const usable = parsedAnalysis(room);
  const state = roomState(room);
  const analysis = usable?.usable && (state === "analyzed" || state === "measured") ? usable : null;
  const out = buildEstimate(
    { analysis, walls: effectiveWalls(room), layout: "straight", priceOverridePerSqft: null, areaEdits: room.adjust.areaEdits },
    AREA_PRODUCT,
    { wasteFactors: { straight: 0, diagonal: 0, herringbone: 0 }, defaultUnits: "imperial" },
  );
  return out.status === "ok" ? out.estimate : null;
}
