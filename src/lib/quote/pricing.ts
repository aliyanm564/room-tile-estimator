// Quote pricing: pure and deterministic. Runs on the SERVER at submission from the submitted rooms
// and the company's CURRENT product row; prices or totals sent by the browser are never used.
//
// Rules (decided 2026-11-29):
//   * Each room's floor area comes from the existing merge (walls, signed AI analysis, closet edits).
//   * One flooring choice per quote. Waste % is the company's setting (no layout options).
//   * Material: total floor area × (1 + waste) → boxes rounded up ONCE on the quote's total
//     (or exact sq ft when the product is sold by the sq ft) × material price per sq ft.
//   * Installation: floor area WITHOUT waste × install price per sq ft (when the product has one).

import { buildEstimate, type AreaEdits, type Estimate, type Walls } from "@/lib/estimate/merge";
import type { RoomAnalysis } from "@/lib/ai/schema";
import { materialCost } from "@/lib/calc/cost";
import { boxesNeeded, purchasedSqft, sqftNeeded } from "@/lib/calc/flooring";
import { addRanges, mapRange, sumRanges } from "@/lib/calc/range";
import type { FlooringProduct, ResultRange, Settings } from "@/types";
import type { ProductRow, ProductType } from "./schema";

export const PRICING_VERSION = "2026-11-29.1";

export interface PricingRoom {
  name: string;
  walls: Walls;
  analysis: RoomAnalysis | null;
  areaEdits: AreaEdits;
}

/** What a quote records about the chosen product, frozen at submission time. */
export interface ProductSnapshot {
  id: string;
  name: string;
  type: ProductType;
  sizeLabel: string | null;
  sqftPerBox: number | null;
  materialPricePerSqft: number;
  installPricePerSqft: number | null;
  currency: "CAD";
  capturedAt: string;
}

export interface RoomPricing {
  name: string;
  areaSqft: ResultRange;
  confidence: Estimate["confidence"];
  confidenceReason: string;
  main: Estimate["main"];
  items: Estimate["items"];
  warnings: Estimate["warnings"];
}

export interface QuoteTotals {
  pricingVersion: string;
  wastePct: number;
  areaSqft: ResultRange;
  sqftNeeded: ResultRange;
  /** Null when sold by the sq ft. */
  boxes: ResultRange | null;
  purchasedSqft: ResultRange;
  materialCost: ResultRange;
  /** Null when the product has no installation price. */
  installCost: ResultRange | null;
  totalCost: ResultRange;
  currency: "CAD";
  isRange: boolean;
}

export type RoomProblem = { roomIndex: number; roomName: string; status: "empty" | "needs_photos" | "unusable" | "invalid"; message: string };

export type QuotePricingResult = { ok: true; rooms: RoomPricing[]; totals: QuoteTotals } | { ok: false; problems: RoomProblem[] };

export function productSnapshot(p: ProductRow, capturedAt: Date): ProductSnapshot {
  return {
    id: p.id,
    name: p.name,
    type: p.type,
    sizeLabel: p.size_label,
    sqftPerBox: p.sqft_per_box,
    materialPricePerSqft: p.material_price_per_sqft,
    installPricePerSqft: p.install_price_per_sqft,
    currency: "CAD",
    capturedAt: capturedAt.toISOString(),
  };
}

/**
 * The merge needs a calc product; only the AREA of each room is used from it here (material is
 * priced once on the quote total below), so plank fields are neutral.
 */
function calcProduct(p: ProductSnapshot): FlooringProduct {
  return {
    id: p.id,
    name: p.name,
    category: "hardwood",
    construction: "solid",
    plankWidthIn: 1,
    plankLengthIn: null,
    randomLengths: true,
    sqftPerBox: p.sqftPerBox,
    pricePerSqft: p.materialPricePerSqft,
    currency: "CAD",
    source: "placeholder",
    sourceUrl: null,
    lastChecked: null,
    verified: false,
  };
}

const PROBLEM_MESSAGES: Record<RoomProblem["status"], string> = {
  empty: "has no photos or measurements yet",
  needs_photos: "needs photos or the other wall measurement",
  unusable: "couldn't be measured from its photos",
  invalid: "has a measurement that doesn't look right",
};

export function priceQuote(rooms: PricingRoom[], product: ProductSnapshot, wastePct: number): QuotePricingResult {
  const settings: Settings = {
    wasteFactors: { straight: wastePct, diagonal: wastePct, herringbone: wastePct },
    defaultUnits: "imperial",
  };
  const cp = calcProduct(product);

  const priced: RoomPricing[] = [];
  const problems: RoomProblem[] = [];
  rooms.forEach((room, roomIndex) => {
    const outcome = buildEstimate(
      { analysis: room.analysis, walls: room.walls, layout: "straight", priceOverridePerSqft: null, areaEdits: room.areaEdits },
      cp,
      settings,
    );
    if (outcome.status !== "ok") {
      problems.push({ roomIndex, roomName: room.name, status: outcome.status, message: `"${room.name}" ${PROBLEM_MESSAGES[outcome.status]}.` });
      return;
    }
    const e = outcome.estimate;
    priced.push({
      name: room.name,
      areaSqft: e.result.areaSqft,
      confidence: e.confidence,
      confidenceReason: e.confidenceReason,
      main: e.main,
      items: e.items,
      warnings: e.warnings,
    });
  });
  if (problems.length > 0) return { ok: false, problems };

  const area = sumRanges(priced.map((r) => r.areaSqft));
  const needed = sqftNeeded(area, wastePct);
  const boxes = product.sqftPerBox === null ? null : boxesNeeded(needed, product.sqftPerBox);
  const purchased = boxes === null || product.sqftPerBox === null ? needed : purchasedSqft(boxes, product.sqftPerBox);
  const material = materialCost(purchased, product.materialPricePerSqft);
  const install = product.installPricePerSqft === null ? null : mapRange(area, (a) => a * product.installPricePerSqft!);
  const total = install ? addRanges(material, install) : material;

  return {
    ok: true,
    rooms: priced,
    totals: {
      pricingVersion: PRICING_VERSION,
      wastePct,
      areaSqft: area,
      sqftNeeded: needed,
      boxes,
      purchasedSqft: purchased,
      materialCost: material,
      installCost: install,
      totalCost: total,
      currency: "CAD",
      isRange: area.low !== area.high,
    },
  };
}
