// Clearly fictional sample quotes for the demo company (used by `npm run seed:demo`). Pure: builds
// the rows; the seed script writes them. Totals are computed with the real pricing code from the
// demo products, so they're exactly what a real submission would store.
//
// Sample quotes are marked by their fixed submission_id (SAMPLE_SUBMISSION_IDS): the seed finds and
// replaces them on every run. Photos are bundled illustrations (scripts/admin/sample-photos), never
// real homes.
import type { RoomAnalysis } from "@/lib/ai/schema";
import { NO_AREA_EDITS, type AreaEdits, type Walls } from "@/lib/estimate/merge";
import type { QuoteInsert } from "@/lib/server/repo";
import { priceQuote, productSnapshot, type PricingRoom } from "./pricing";
import type { ProductRow } from "./schema";

// Fictional names; plausible Canadian prices (CAD per sq ft). Not real products or quotes.
export interface DemoProduct {
  name: string;
  type: "hardwood" | "engineered" | "laminate" | "lvp" | "tile" | "carpet" | "other";
  size_label: string;
  sqft_per_box: number | null;
  material_price_per_sqft: number;
  install_price_per_sqft: number | null;
}

export const DEMO_PRODUCTS: DemoProduct[] = [
  { name: "Lakeshore Natural Red Oak", type: "hardwood", size_label: '3¼" strip, random lengths', sqft_per_box: 20, material_price_per_sqft: 6.49, install_price_per_sqft: 3.25 },
  { name: "Harbour Grey Engineered Oak", type: "engineered", size_label: '7" x 72"', sqft_per_box: 26, material_price_per_sqft: 7.29, install_price_per_sqft: 3.5 },
  { name: "Cedar Ridge Laminate, Driftwood", type: "laminate", size_label: '7½" x 50"', sqft_per_box: 23.4, material_price_per_sqft: 2.79, install_price_per_sqft: 2.25 },
  { name: "Stonebrook Vinyl Plank, Coastal Ash", type: "lvp", size_label: '9" x 60"', sqft_per_box: 22.5, material_price_per_sqft: 3.99, install_price_per_sqft: 2.5 },
  { name: "Marbella Porcelain Tile, Ivory", type: "tile", size_label: '12" x 24"', sqft_per_box: 15.5, material_price_per_sqft: 4.49, install_price_per_sqft: 6.5 },
  { name: "Northfield Plush Carpet, Oat", type: "carpet", size_label: "12 ft roll", sqft_per_box: null, material_price_per_sqft: 3.25, install_price_per_sqft: 1.75 },
];

const r = (low: number, likely: number, high: number) => ({ low, likely, high });

/** A synthetic, usable analysis (never from a real photo). */
export function syntheticAnalysis(o: {
  promptId?: string;
  roomType: string;
  main: [ReturnType<typeof r>, ReturnType<typeof r>];
  known?: { valueFt: number; which: "longest" | "shortest" };
  closet?: [ReturnType<typeof r>, ReturnType<typeof r>];
  island?: [ReturnType<typeof r>, ReturnType<typeof r>];
  photos: number;
}): RoomAnalysis {
  return {
    usable: true,
    issues: [],
    roomType: o.roomType,
    shape: "rectangle",
    sections: [
      { label: "main", lengthFt: o.main[0], widthFt: o.main[1], knownMeasurementAppliedTo: o.known ? (o.known.which === "longest" ? "length" : "width") : null },
      ...(o.closet ? [{ label: "closet" as const, lengthFt: o.closet[0], widthFt: o.closet[1], knownMeasurementAppliedTo: null }] : []),
    ],
    obstacles: o.island ? [{ label: "kitchen island", lengthFt: o.island[0], widthFt: o.island[1] }] : [],
    scaleReferences: [{ object: "interior door", assumedSize: "80 in tall", photoIndex: 1 }],
    confidence: "medium",
    confidenceReason: "A door and outlets give a reasonable scale; one wall is partly hidden.",
    existingFloor: "carpet",
    notes: [],
    photos: Array.from({ length: o.photos }, () => ({ lens: "standard" as const, focalLength35mm: 26, width: 800, height: 600, sourceFormat: "jpeg" as const })),
    meta: {
      model: "claude-sonnet-5-5",
      promptId: o.promptId ?? "v3",
      promptVersion: "sample",
      knownMeasurement: o.known ?? null,
      inputTokens: 0,
      outputTokens: 0,
      estimatedCostUsd: 0,
      durationMs: 0,
      attempts: 1,
    },
  } as unknown as RoomAnalysis;
}

export interface SampleRoom {
  name: string;
  walls: Walls;
  analysis: RoomAnalysis | null;
  areaEdits: AreaEdits;
  /** Photos the quote expects for this room. */
  photoCount: number;
  /** Bundled photo files actually uploaded (fewer than photoCount = "some photos missing"). */
  photoFiles: string[];
}

export interface SampleQuote {
  submissionId: string;
  customerName: string;
  email: string | null;
  phone: string | null;
  message: string | null;
  status: "new" | "contacted" | "closed";
  /** How long ago it was "received". */
  ageHours: number;
  productName: string;
  rooms: SampleRoom[];
}

/** Fixed ids = the marker the seed uses to find and replace sample quotes. */
export const SAMPLE_SUBMISSION_IDS = [
  "5a3b1e00-0000-4000-8000-000000000001",
  "5a3b1e00-0000-4000-8000-000000000002",
  "5a3b1e00-0000-4000-8000-000000000003",
  "5a3b1e00-0000-4000-8000-000000000004",
] as const;

const measured = (name: string, longerFt: number, shorterFt: number): SampleRoom => ({
  name,
  walls: { longerFt, shorterFt },
  analysis: null,
  areaEdits: NO_AREA_EDITS,
  photoCount: 0,
  photoFiles: [],
});

export const SAMPLE_QUOTES: SampleQuote[] = [
  {
    submissionId: SAMPLE_SUBMISSION_IDS[0],
    customerName: "Sample: Priya Shah",
    email: "priya.sample@example.com",
    phone: "555-0142",
    message: "Hoping to have this done before the holidays. Weekday mornings are best to reach me.",
    status: "new",
    ageHours: 3,
    productName: "Stonebrook Vinyl Plank, Coastal Ash",
    rooms: [
      {
        name: "Basement family room",
        walls: { longerFt: null, shorterFt: null },
        analysis: syntheticAnalysis({ roomType: "family room", main: [r(18, 19.5, 21), r(12.5, 13.5, 14.5)], photos: 2 }),
        areaEdits: NO_AREA_EDITS,
        photoCount: 2,
        photoFiles: ["living.jpg", "hallway.jpg"],
      },
    ],
  },
  {
    submissionId: SAMPLE_SUBMISSION_IDS[1],
    customerName: "Sample: Jordan Lee",
    email: "jordan.sample@example.com",
    phone: null,
    message: null,
    status: "new",
    ageHours: 26,
    productName: "Harbour Grey Engineered Oak",
    rooms: [measured("Living room", 16, 13.5), { ...measured("Dining room", 12, 11), areaEdits: { ai: {}, manualClosets: [{ id: "c1", label: "Coat closet", widthFt: 3, depthFt: 2 }] } }],
  },
  {
    submissionId: SAMPLE_SUBMISSION_IDS[2],
    customerName: "Sample: Marc Tremblay",
    email: null,
    phone: "(555) 010-0177",
    message: "Three bedrooms upstairs. Carpet is coming out.",
    status: "contacted",
    ageHours: 4 * 24 + 5,
    productName: "Lakeshore Natural Red Oak",
    rooms: [
      {
        name: "Main bedroom",
        walls: { longerFt: null, shorterFt: 11.5 },
        analysis: syntheticAnalysis({ roomType: "bedroom", main: [r(13, 14, 15), r(11.5, 11.5, 11.5)], known: { valueFt: 11.5, which: "shortest" }, closet: [r(5, 6, 7), r(2, 2, 2.5)], photos: 2 }),
        areaEdits: NO_AREA_EDITS,
        photoCount: 2,
        photoFiles: ["bedroom.jpg"], // one photo never arrived → "some photos missing"
      },
      measured("Second bedroom", 11, 10),
      {
        name: "Third bedroom",
        walls: { longerFt: null, shorterFt: null },
        analysis: syntheticAnalysis({ roomType: "bedroom", main: [r(9.5, 10.5, 11.5), r(9, 9.5, 10.5)], closet: [r(4, 5, 6), r(2, 2, 2.5)], photos: 1 }),
        areaEdits: NO_AREA_EDITS,
        photoCount: 1,
        photoFiles: [],
      },
    ],
  },
  {
    submissionId: SAMPLE_SUBMISSION_IDS[3],
    customerName: "Sample: Dana Okafor",
    email: "dana.sample@example.com",
    phone: "555-0199",
    message: "Kitchen only. We'd like a warm white tile.",
    status: "closed",
    ageHours: 12 * 24,
    productName: "Marbella Porcelain Tile, Ivory",
    rooms: [
      {
        name: "Kitchen",
        walls: { longerFt: null, shorterFt: null },
        analysis: syntheticAnalysis({ roomType: "kitchen", main: [r(13, 14, 15.5), r(10.5, 11.5, 12.5)], island: [r(5, 6, 7), r(2.5, 3, 3.5)], photos: 1 }),
        areaEdits: NO_AREA_EDITS,
        photoCount: 1,
        photoFiles: ["kitchen.jpg"],
      },
    ],
  },
];

export interface BuiltSampleQuote {
  sample: SampleQuote;
  insert: QuoteInsert;
  createdAt: Date;
  photosStatus: "none" | "complete" | "incomplete";
}

/** Builds the rows for the sample quotes, priced with the given company products and waste %. */
export function buildSampleQuotes(companyId: string, products: ProductRow[], wastePct: number, now: Date): BuiltSampleQuote[] {
  return SAMPLE_QUOTES.map((sample) => {
    const product = products.find((p) => p.name === sample.productName);
    if (!product) throw new Error(`Sample quote product "${sample.productName}" isn't in the demo catalog.`);
    const createdAt = new Date(now.getTime() - sample.ageHours * 3600_000);
    const snapshot = productSnapshot(product, createdAt);
    const rooms: PricingRoom[] = sample.rooms.map((rm) => ({ name: rm.name, walls: rm.walls, analysis: rm.analysis, areaEdits: rm.areaEdits }));
    const pricing = priceQuote(rooms, snapshot, wastePct);
    if (!pricing.ok) throw new Error(`Sample quote "${sample.customerName}" couldn't be priced: ${pricing.problems[0].message}`);
    const expected = sample.rooms.reduce((n, rm) => n + rm.photoCount, 0);
    const uploaded = sample.rooms.reduce((n, rm) => n + rm.photoFiles.length, 0);
    return {
      sample,
      createdAt,
      photosStatus: expected === 0 ? "none" : uploaded < expected ? "incomplete" : "complete",
      insert: {
        company_id: companyId,
        submission_id: sample.submissionId,
        customer_name: sample.customerName,
        customer_email: sample.email,
        customer_phone: sample.phone,
        message: sample.message,
        rooms: sample.rooms.map((rm, i) => ({
          name: rm.name,
          walls: rm.walls,
          areaEdits: rm.areaEdits,
          photoCount: rm.photoCount,
          analysis: rm.analysis,
          result: pricing.rooms[i],
        })),
        product: snapshot,
        totals: pricing.totals,
        expected_photo_count: expected,
        photo_consent_at: expected > 0 ? createdAt.toISOString() : null,
      },
    };
  });
}
