import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSampleQuotes, DEMO_PRODUCTS, SAMPLE_QUOTES, SAMPLE_SUBMISSION_IDS } from "@/lib/quote/sample-quotes";
import type { ProductRow } from "@/lib/quote/schema";

const products: ProductRow[] = DEMO_PRODUCTS.map((p, i) => ({ ...p, id: `00000000-0000-4000-8000-00000000000${i}`, company_id: "c", image_path: null, active: true, sort_order: i }));

describe("demo sample quotes", () => {
  const built = buildSampleQuotes("c", products, 0.1, new Date("2026-11-29T12:00:00Z"));

  it("4 clearly fictional quotes, marked by fixed submission ids", () => {
    expect(built.map((b) => b.insert.submission_id)).toEqual([...SAMPLE_SUBMISSION_IDS]);
    for (const b of built) {
      expect(b.insert.customer_name.startsWith("Sample: ")).toBe(true);
      if (b.insert.customer_email) expect(b.insert.customer_email.endsWith("@example.com")).toBe(true);
      if (b.insert.customer_phone) expect(b.insert.customer_phone).toMatch(/555/);
    }
  });

  it("cover the demo cases: statuses, room counts, measured vs AI-estimated, missing photos, products", () => {
    expect(new Set(built.map((b) => b.sample.status))).toEqual(new Set(["new", "contacted", "closed"]));
    expect(new Set(built.map((b) => b.sample.rooms.length)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(built.map((b) => b.sample.productName)).size).toBe(4);
    const totals = built.map((b) => b.insert.totals as { isRange: boolean });
    expect(totals.some((t) => !t.isRange)).toBe(true); // all walls measured
    expect(totals.some((t) => t.isRange)).toBe(true); // AI-estimated
    expect(built.filter((b) => b.photosStatus === "incomplete")).toHaveLength(1);
  });

  it("are priced by the real pricing code from the demo catalog", () => {
    const jordan = built.find((b) => b.sample.customerName === "Sample: Jordan Lee")!;
    // 16 × 13.5 + 12 × 11 + 3 × 2 closet = 354 sq ft; +10% = 389.4 → 15 boxes of 26 = 390 sq ft × $7.29 = $2,843.10; install 354 × $3.50 = $1,239.
    expect(jordan.insert.totals).toMatchObject({ areaSqft: { likely: 354 }, boxes: { likely: 15 }, materialCost: { likely: expect.closeTo(2843.1, 6) }, installCost: { likely: expect.closeTo(1239, 6) } });
    expect(jordan.insert.product).toMatchObject({ name: "Harbour Grey Engineered Oak", materialPricePerSqft: 7.29 });
  });

  it("only use bundled placeholder images that exist", () => {
    for (const q of SAMPLE_QUOTES) for (const r of q.rooms) for (const f of r.photoFiles) expect(existsSync(join(__dirname, "../../scripts/admin/sample-photos", f)), f).toBe(true);
  });
});
