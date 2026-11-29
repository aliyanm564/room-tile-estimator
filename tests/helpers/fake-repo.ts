// In-memory Repo for unit tests (no network). Rate limits mirror public.consume_rate_limits:
// all buckets pass and are counted, or nothing is counted.
import { randomUUID } from "node:crypto";
import type { RoomAnalyzer } from "@/lib/ai";
import { retryAfterSeconds, windowStart } from "@/lib/rate-limit/limits";
import type { CompanyRow, ProductRow } from "@/lib/quote/schema";
import type { ServerDeps } from "@/lib/server/deps";
import type { AnalysisLogEntry, QuoteInsert, QuotePhotoInsert, Repo, StoredQuote } from "@/lib/server/repo";
import { serverEnv } from "@/lib/supabase/env";

export interface FakeState {
  companies: CompanyRow[];
  products: ProductRow[];
  counters: Map<string, number>;
  quotes: (QuoteInsert & { id: string; created_at: Date; photos_status: StoredQuote["photosStatus"] })[];
  photos: QuotePhotoInsert[];
  stored: Map<string, Uint8Array>;
  logs: AnalysisLogEntry[];
}

export const COMPANY_A = "0a000000-0000-4000-8000-000000000001";
export const COMPANY_B = "0b000000-0000-4000-8000-000000000002";
export const PRODUCT_A = "1a000000-0000-4000-8000-000000000001";
export const PRODUCT_A_INACTIVE = "1a000000-0000-4000-8000-000000000002";
export const PRODUCT_B = "1b000000-0000-4000-8000-000000000001";

export function company(over: Partial<CompanyRow> = {}): CompanyRow {
  return {
    id: COMPANY_A,
    slug: "acme-floors",
    name: "Acme Floors",
    logo_path: null,
    contact_email: "hi@acme.example",
    contact_phone: null,
    waste_pct: 0.1,
    daily_analysis_limit: 50,
    active: true,
    ...over,
  };
}

export function productRow(over: Partial<ProductRow> = {}): ProductRow {
  return {
    id: PRODUCT_A,
    company_id: COMPANY_A,
    name: "Test Oak",
    type: "hardwood",
    size_label: '5" x 48"',
    sqft_per_box: 20,
    material_price_per_sqft: 5,
    install_price_per_sqft: 3,
    image_path: null,
    active: true,
    sort_order: 0,
    ...over,
  };
}

export function seedState(): FakeState {
  return {
    companies: [company(), company({ id: COMPANY_B, slug: "beta-floors", name: "Beta Floors" })],
    products: [
      productRow(),
      productRow({ id: PRODUCT_A_INACTIVE, name: "Old Oak", active: false }),
      productRow({ id: PRODUCT_B, company_id: COMPANY_B, name: "Beta Tile", type: "tile", material_price_per_sqft: 9 }),
    ],
    counters: new Map(),
    quotes: [],
    photos: [],
    stored: new Map(),
    logs: [],
  };
}

function toStored(q: FakeState["quotes"][number]): StoredQuote {
  return {
    id: q.id,
    companyId: q.company_id,
    submissionId: q.submission_id,
    createdAt: q.created_at,
    expectedPhotoCount: q.expected_photo_count,
    photosStatus: q.photos_status,
    roomPhotoCounts: (q.rooms as { photoCount: number }[]).map((r) => r.photoCount),
    totals: q.totals as Record<string, unknown>,
    productName: (q.product as { name?: string }).name ?? null,
  };
}

export function createFakeRepo(s: FakeState, clock: () => Date): Repo {
  return {
    async findActiveCompanyBySlug(slug) {
      return s.companies.find((c) => c.slug === slug && c.active) ?? null;
    },
    async listActiveProducts(companyId) {
      return s.products.filter((p) => p.company_id === companyId && p.active).sort((a, b) => a.sort_order - b.sort_order);
    },
    async findProduct(companyId, productId) {
      return s.products.find((p) => p.company_id === companyId && p.id === productId) ?? null;
    },
    async consumeRateLimits(checks, now) {
      const keys = checks.map((c) => `${c.bucket}@${windowStart(now, c.window).toISOString()}`);
      for (const [i, c] of checks.entries()) {
        if ((s.counters.get(keys[i]) ?? 0) >= c.limit) return { allowed: false, check: c, retryAfterSeconds: retryAfterSeconds(now, c.window) };
      }
      for (const k of keys) s.counters.set(k, (s.counters.get(k) ?? 0) + 1);
      return { allowed: true };
    },
    async logAnalysis(entry) {
      s.logs.push(entry);
    },
    async findQuoteBySubmissionId(submissionId) {
      const q = s.quotes.find((x) => x.submission_id === submissionId);
      return q ? toStored(q) : null;
    },
    async insertQuote(q) {
      const existing = s.quotes.find((x) => x.submission_id === q.submission_id);
      if (existing) return toStored(existing);
      // Mirrors the DB trigger: status + retention are decided by the database.
      const row = { ...structuredClone(q), id: randomUUID(), created_at: clock(), photos_status: q.expected_photo_count > 0 ? ("uploading" as const) : ("none" as const) };
      s.quotes.push(row);
      return toStored(row);
    },
    async getQuote(id) {
      const q = s.quotes.find((x) => x.id === id);
      return q ? toStored(q) : null;
    },
    async listPhotoSlots(quoteId) {
      return s.photos.filter((p) => p.quote_id === quoteId).map((p) => ({ roomIndex: p.room_index, position: p.position }));
    },
    async storePhoto(path, jpeg) {
      s.stored.set(path, jpeg);
    },
    async insertQuotePhotos(rows) {
      for (const r of rows) {
        if (!s.photos.some((p) => p.quote_id === r.quote_id && p.room_index === r.room_index && p.position === r.position)) s.photos.push(r);
      }
    },
    async setPhotosStatus(quoteId, status) {
      const q = s.quotes.find((x) => x.id === quoteId);
      if (q) q.photos_status = status;
    },
  };
}

export function fakeDeps(o: { state?: FakeState; analyzer?: RoomAnalyzer; now?: Date; limits?: Partial<ServerDeps["env"]["limits"]> } = {}) {
  const state = o.state ?? seedState();
  let now = o.now ?? new Date("2026-11-29T15:30:00Z");
  const env = serverEnv();
  const deps: ServerDeps = {
    repo: createFakeRepo(state, () => now),
    analyzer: o.analyzer ?? { analyzeRoom: async () => { throw new Error("analyzer not expected in this test"); } },
    env: { ...env, limits: { ...env.limits, ...o.limits } },
    now: () => now,
  };
  return { deps, state, setNow: (d: Date) => (now = d) };
}
