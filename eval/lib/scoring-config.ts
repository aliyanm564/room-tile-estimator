// The eval scores FLOOR AREA, which doesn't depend on a product's price or box size. The merge still
// needs a product and waste settings, so the eval uses these neutral constants (it used to borrow the
// old config catalog, which was removed with the local-only app in Phase 6c).
import type { FlooringProduct, Settings } from "@/types";

export const EVAL_PRODUCT: FlooringProduct = {
  id: "eval-neutral",
  name: "Eval (area only)",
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

export const EVAL_SETTINGS: Settings = { wasteFactors: { straight: 0.1, diagonal: 0.15, herringbone: 0.15 }, defaultUnits: "imperial" };
