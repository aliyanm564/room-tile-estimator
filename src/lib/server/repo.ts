// Server data layer for the customer-facing routes. Route handlers depend on this interface, so unit
// tests use an in-memory fake (no network) and integration tests use the real Supabase version.
// The Supabase implementation uses the SECRET key (customers have no direct table access); every
// method scopes its queries by company explicitly.

import type { SupabaseClient } from "@supabase/supabase-js";
import { consumeRateLimits } from "@/lib/rate-limit/consume";
import type { RateCheck, RateResult } from "@/lib/rate-limit/limits";
import { CompanyRowSchema, ProductRowSchema, type CompanyRow, type ProductRow } from "@/lib/quote/schema";

export { PUBLIC_ASSETS_BUCKET, QUOTE_PHOTOS_BUCKET } from "@/lib/storage-buckets";
import { QUOTE_PHOTOS_BUCKET } from "@/lib/storage-buckets";

export type PhotosStatus = "none" | "uploading" | "complete" | "incomplete";

export interface QuoteInsert {
  company_id: string;
  submission_id: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  message: string | null;
  rooms: unknown[];
  product: object;
  totals: object;
  expected_photo_count: number;
  photo_consent_at: string | null;
}

export interface StoredQuote {
  id: string;
  companyId: string;
  submissionId: string;
  createdAt: Date;
  expectedPhotoCount: number;
  photosStatus: PhotosStatus;
  /** Photos expected per room (from the rooms snapshot). */
  roomPhotoCounts: number[];
  /** As saved at submission (for the customer's confirmation screen). */
  totals: Record<string, unknown>;
  productName: string | null;
}

export interface QuotePhotoInsert {
  quote_id: string;
  company_id: string;
  room_index: number;
  position: number;
  storage_path: string;
  bytes: number;
}

export interface AnalysisLogEntry {
  company_id: string | null;
  /** "legacy" was the removed /api/estimate route; kept in the DB check for old rows. */
  route: "company";
  ok: boolean;
  error_code: string | null;
  model: string | null;
  prompt_version: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  estimated_cost_usd: number | null;
  duration_ms: number | null;
}

export interface Repo {
  findActiveCompanyBySlug(slug: string): Promise<CompanyRow | null>;
  listActiveProducts(companyId: string): Promise<ProductRow[]>;
  /** Any status; callers check `active`. Null if it doesn't exist or belongs to another company. */
  findProduct(companyId: string, productId: string): Promise<ProductRow | null>;
  consumeRateLimits(checks: RateCheck[], now: Date): Promise<RateResult>;
  /** Never throws: logging must not break an analysis. */
  logAnalysis(entry: AnalysisLogEntry): Promise<void>;
  findQuoteBySubmissionId(submissionId: string): Promise<StoredQuote | null>;
  /** Inserts, or returns the existing quote if this submission id was already used (race-safe). */
  insertQuote(q: QuoteInsert): Promise<StoredQuote>;
  getQuote(quoteId: string): Promise<StoredQuote | null>;
  /** Uploaded (not deleted) photo slots for a quote. */
  listPhotoSlots(quoteId: string): Promise<{ roomIndex: number; position: number }[]>;
  storePhoto(path: string, jpeg: Uint8Array): Promise<void>;
  insertQuotePhotos(rows: QuotePhotoInsert[]): Promise<void>;
  setPhotosStatus(quoteId: string, status: PhotosStatus): Promise<void>;
}

const COMPANY_COLUMNS = "id, slug, name, logo_path, contact_email, contact_phone, waste_pct, daily_analysis_limit, active";
const PRODUCT_COLUMNS =
  "id, company_id, name, type, size_label, sqft_per_box, material_price_per_sqft, install_price_per_sqft, image_path, active, sort_order";
const QUOTE_COLUMNS = "id, company_id, submission_id, created_at, expected_photo_count, photos_status, rooms, totals, product_name:product->>name";

function dbError(what: string, error: { message: string; code?: string }): Error {
  return new Error(`${what}: ${error.message}${error.code ? ` (${error.code})` : ""}`);
}

function toStoredQuote(row: {
  id: string;
  company_id: string;
  submission_id: string;
  created_at: string;
  expected_photo_count: number;
  photos_status: PhotosStatus;
  rooms: { photoCount?: unknown }[];
  totals?: Record<string, unknown> | null;
  product_name?: string | null;
}): StoredQuote {
  return {
    id: row.id,
    companyId: row.company_id,
    submissionId: row.submission_id,
    createdAt: new Date(row.created_at),
    expectedPhotoCount: row.expected_photo_count,
    photosStatus: row.photos_status,
    roomPhotoCounts: (row.rooms ?? []).map((r) => (typeof r?.photoCount === "number" ? r.photoCount : 0)),
    totals: row.totals ?? {},
    productName: row.product_name ?? null,
  };
}

export function createSupabaseRepo(admin: SupabaseClient): Repo {
  return {
    async findActiveCompanyBySlug(slug) {
      const { data, error } = await admin.from("companies").select(COMPANY_COLUMNS).eq("slug", slug).eq("active", true).maybeSingle();
      if (error) throw dbError("findActiveCompanyBySlug", error);
      return data ? CompanyRowSchema.parse(data) : null;
    },

    async listActiveProducts(companyId) {
      const { data, error } = await admin
        .from("products")
        .select(PRODUCT_COLUMNS)
        .eq("company_id", companyId)
        .eq("active", true)
        .order("sort_order")
        .order("name");
      if (error) throw dbError("listActiveProducts", error);
      return (data ?? []).map((p) => ProductRowSchema.parse(p));
    },

    async findProduct(companyId, productId) {
      const { data, error } = await admin.from("products").select(PRODUCT_COLUMNS).eq("company_id", companyId).eq("id", productId).maybeSingle();
      if (error) throw dbError("findProduct", error);
      return data ? ProductRowSchema.parse(data) : null;
    },

    consumeRateLimits: (checks, now) => consumeRateLimits(admin, checks, now),

    async logAnalysis(entry) {
      try {
        const { error } = await admin.from("analysis_log").insert(entry);
        if (error) console.error(`[analysis_log] insert failed: ${error.message}`);
      } catch (e) {
        console.error("[analysis_log] insert failed", e);
      }
    },

    async findQuoteBySubmissionId(submissionId) {
      const { data, error } = await admin.from("quote_requests").select(QUOTE_COLUMNS).eq("submission_id", submissionId).maybeSingle();
      if (error) throw dbError("findQuoteBySubmissionId", error);
      return data ? toStoredQuote(data) : null;
    },

    async insertQuote(q) {
      const { data, error } = await admin.from("quote_requests").insert(q).select(QUOTE_COLUMNS).single();
      if (error) {
        // 23505 = unique violation: the same submission arrived twice at once. Return the first one.
        if (error.code === "23505") {
          const existing = await this.findQuoteBySubmissionId(q.submission_id);
          if (existing) return existing;
        }
        throw dbError("insertQuote", error);
      }
      return toStoredQuote(data);
    },

    async getQuote(quoteId) {
      const { data, error } = await admin.from("quote_requests").select(QUOTE_COLUMNS).eq("id", quoteId).maybeSingle();
      if (error) throw dbError("getQuote", error);
      return data ? toStoredQuote(data) : null;
    },

    async listPhotoSlots(quoteId) {
      const { data, error } = await admin.from("quote_photos").select("room_index, position").eq("quote_id", quoteId).is("deleted_at", null);
      if (error) throw dbError("listPhotoSlots", error);
      return (data ?? []).map((r) => ({ roomIndex: r.room_index as number, position: r.position as number }));
    },

    async storePhoto(path, jpeg) {
      // upsert: a retried upload after a partial failure overwrites the same slot.
      const { error } = await admin.storage.from(QUOTE_PHOTOS_BUCKET).upload(path, jpeg, { contentType: "image/jpeg", upsert: true });
      if (error) throw dbError(`storePhoto ${path}`, error);
    },

    async insertQuotePhotos(rows) {
      const { error } = await admin.from("quote_photos").upsert(rows, { onConflict: "quote_id,room_index,position", ignoreDuplicates: true });
      if (error) throw dbError("insertQuotePhotos", error);
    },

    async setPhotosStatus(quoteId, status) {
      const { error } = await admin.from("quote_requests").update({ photos_status: status }).eq("id", quoteId);
      if (error) throw dbError("setPhotosStatus", error);
    },
  };
}
