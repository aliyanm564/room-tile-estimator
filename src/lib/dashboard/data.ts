// Dashboard data layer. EVERY function takes the logged-in user's Supabase client (publishable key +
// session), so row-level security decides what they can see and change; the secret key is never used
// here. Server actions call these with createServerSupabase(); integration tests call them with
// signed-in test clients.
import type { SupabaseClient } from "@supabase/supabase-js";
import * as z from "zod/v4";
import { CompanyRowSchema, ProductRowSchema, type CompanyRow, type ProductRow } from "@/lib/quote/schema";
import { PUBLIC_ASSETS_BUCKET, QUOTE_PHOTOS_BUCKET } from "@/lib/storage-buckets";
import type { PhotosStatus, QuoteStatus } from "./display";
import type { CompanyInput, ProductInput } from "./forms";
import { isOwnAssetPath } from "./images";

/** A failure with a message safe to show the user. */
export class DashboardError extends Error {
  constructor(
    readonly userMessage: string,
    detail?: string,
  ) {
    super(detail ?? userMessage);
  }
}

const fail = (userMessage: string, error: { message: string }) => new DashboardError(userMessage, error.message);

export type Role = "owner" | "staff";

export interface DashboardContext {
  userId: string;
  email: string;
  role: Role;
  company: CompanyRow;
}

const COMPANY_COLUMNS = "id, slug, name, logo_path, contact_email, contact_phone, waste_pct, daily_analysis_limit, active";
const PRODUCT_COLUMNS =
  "id, company_id, name, type, size_label, sqft_per_box, material_price_per_sqft, install_price_per_sqft, image_path, active, sort_order";

/** The user's company and role, read through RLS. Null if they aren't a member of any company. */
export async function getMembership(db: SupabaseClient, userId: string): Promise<{ role: Role; company: CompanyRow } | null> {
  const { data, error } = await db.from("company_members").select(`role, companies(${COMPANY_COLUMNS})`).eq("user_id", userId).maybeSingle();
  if (error) throw fail("We couldn't load your company. Please try again.", error);
  if (!data?.companies) return null;
  return { role: data.role as Role, company: CompanyRowSchema.parse(data.companies) };
}

// ---- Products --------------------------------------------------------------------------------

export async function listProducts(db: SupabaseClient, companyId: string): Promise<ProductRow[]> {
  const { data, error } = await db.from("products").select(PRODUCT_COLUMNS).eq("company_id", companyId).order("sort_order").order("name");
  if (error) throw fail("We couldn't load your flooring list. Please try again.", error);
  return (data ?? []).map((p) => ProductRowSchema.parse(p));
}

export async function getProduct(db: SupabaseClient, companyId: string, id: string): Promise<ProductRow | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const { data, error } = await db.from("products").select(PRODUCT_COLUMNS).eq("company_id", companyId).eq("id", id).maybeSingle();
  if (error) throw fail("We couldn't load this flooring. Please try again.", error);
  return data ? ProductRowSchema.parse(data) : null;
}

const toRow = (p: ProductInput) => ({
  name: p.name,
  type: p.type,
  size_label: p.sizeLabel,
  sqft_per_box: p.sqftPerBox,
  material_price_per_sqft: p.materialPricePerSqft,
  install_price_per_sqft: p.installPricePerSqft,
  active: p.active,
});

/** Best effort: removing an old image must never fail the save that replaced it. */
async function removeAsset(db: SupabaseClient, companyId: string, path: string | null | undefined): Promise<void> {
  if (!path || !isOwnAssetPath(companyId, path)) return;
  const { error } = await db.storage.from(PUBLIC_ASSETS_BUCKET).remove([path]);
  if (error) console.error(`[dashboard] couldn't remove old image ${path}: ${error.message}`);
}

function checkImagePath(companyId: string, path: string | null) {
  if (path !== null && !isOwnAssetPath(companyId, path)) throw new DashboardError("That image doesn't belong to your company.");
}

export async function createProduct(db: SupabaseClient, companyId: string, input: ProductInput, imagePath: string | null): Promise<string> {
  checkImagePath(companyId, imagePath);
  const { data: last } = await db.from("products").select("sort_order").eq("company_id", companyId).order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await db
    .from("products")
    .insert({ ...toRow(input), company_id: companyId, image_path: imagePath, sort_order: (last?.sort_order ?? -1) + 1 })
    .select("id")
    .single();
  if (error) throw fail("We couldn't save this flooring. Please try again.", error);
  return data.id as string;
}

/**
 * Updates a product. `image`: undefined = keep, null = remove, string = the newly uploaded path.
 * A replaced or removed image file is deleted after the row is saved.
 */
export async function updateProduct(db: SupabaseClient, companyId: string, id: string, input: ProductInput, image?: string | null): Promise<void> {
  const current = await getProduct(db, companyId, id);
  if (!current) throw new DashboardError("This flooring no longer exists. It may have been deleted.");
  if (image !== undefined) checkImagePath(companyId, image);
  const row = image === undefined ? toRow(input) : { ...toRow(input), image_path: image };
  const { data, error } = await db.from("products").update(row).eq("company_id", companyId).eq("id", id).select("id");
  if (error) throw fail("We couldn't save your changes. Please try again.", error);
  if (!data?.length) throw new DashboardError("You don't have permission to change this flooring.");
  if (image !== undefined && current.image_path && current.image_path !== image) await removeAsset(db, companyId, current.image_path);
}

export async function setProductVisible(db: SupabaseClient, companyId: string, id: string, visible: boolean): Promise<void> {
  const { data, error } = await db.from("products").update({ active: visible }).eq("company_id", companyId).eq("id", id).select("id");
  if (error) throw fail("We couldn't change this flooring. Please try again.", error);
  if (!data?.length) throw new DashboardError("This flooring no longer exists.");
}

/** Moves a product one place up or down; renumbers the list 0..n-1 so ties can't get stuck. */
export async function moveProduct(db: SupabaseClient, companyId: string, id: string, direction: "up" | "down"): Promise<void> {
  const list = await listProducts(db, companyId);
  const i = list.findIndex((p) => p.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  for (const [index, p] of list.entries()) {
    if (p.sort_order === index) continue;
    const { error } = await db.from("products").update({ sort_order: index }).eq("company_id", companyId).eq("id", p.id);
    if (error) throw fail("We couldn't reorder the list. Please try again.", error);
  }
}

/** Deletes a product and its image. Submitted quotes keep their own saved copy of it. */
export async function deleteProduct(db: SupabaseClient, companyId: string, id: string): Promise<void> {
  const current = await getProduct(db, companyId, id);
  if (!current) return;
  const { data, error } = await db.from("products").delete().eq("company_id", companyId).eq("id", id).select("id");
  if (error) throw fail("We couldn't delete this flooring. Please try again.", error);
  if (!data?.length) throw new DashboardError("You don't have permission to delete this flooring.");
  await removeAsset(db, companyId, current.image_path);
}

/** Removes a just-uploaded file whose save failed (so it doesn't linger unused). */
export const discardUpload = (db: SupabaseClient, companyId: string, path: string | null) => removeAsset(db, companyId, path);

// ---- Company settings (owners only; RLS + column grants enforce it) ------------------------

/** `logo`: undefined = keep, null = remove, string = new path. Returns false if not allowed. */
export async function updateCompany(db: SupabaseClient, company: CompanyRow, input: CompanyInput, logo?: string | null): Promise<void> {
  if (logo !== undefined) checkImagePath(company.id, logo);
  const row = {
    name: input.name,
    contact_email: input.contactEmail,
    contact_phone: input.contactPhone,
    waste_pct: input.wastePct,
    ...(logo === undefined ? {} : { logo_path: logo }),
  };
  const { data, error } = await db.from("companies").update(row).eq("id", company.id).select("id");
  if (error) {
    if (error.code === "42501") throw new DashboardError("Only the company owner can change these settings.", error.message);
    throw fail("We couldn't save the settings. Please try again.", error);
  }
  if (!data?.length) throw new DashboardError("Only the company owner can change these settings.");
  if (logo !== undefined && company.logo_path && company.logo_path !== logo) await removeAsset(db, company.id, company.logo_path);
}

// ---- Quotes ----------------------------------------------------------------------------------

export interface QuoteListItem {
  id: string;
  created_at: string;
  customer_name: string;
  status: QuoteStatus;
  photos_status: PhotosStatus;
  expected_photo_count: number;
  photos_delete_after: string | null;
  room_count: number;
  product_name: string | null;
  total_likely: number | null;
  total_low: number | null;
  total_high: number | null;
  area_likely: number | null;
  /** True for "Try with a sample home" quotes (demo company). */
  is_sample: boolean | null;
}

export async function listQuotes(db: SupabaseClient, companyId: string, status: QuoteStatus | null): Promise<QuoteListItem[]> {
  let q = db
    .from("quote_requests")
    .select(
      "id, created_at, customer_name, status, photos_status, expected_photo_count, photos_delete_after, room_count, product_name:product->>name, total_likely:totals->totalCost->likely, total_low:totals->totalCost->low, total_high:totals->totalCost->high, area_likely:totals->areaSqft->likely, is_sample:totals->sample",
    )
    .eq("company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw fail("We couldn't load your quotes. Please try again.", error);
  return (data ?? []) as unknown as QuoteListItem[];
}

export async function countNewQuotes(db: SupabaseClient, companyId: string): Promise<number> {
  const { count, error } = await db.from("quote_requests").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "new");
  if (error) return 0;
  return count ?? 0;
}

export async function getQuote(db: SupabaseClient, companyId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const { data, error } = await db.from("quote_requests").select("*").eq("company_id", companyId).eq("id", id).maybeSingle();
  if (error) throw fail("We couldn't load this quote. Please try again.", error);
  return data;
}

export const QuoteStatusSchema = z.enum(["new", "contacted", "closed"]);

/** Status is the only thing a company can change on a quote (enforced by a column grant). */
export async function setQuoteStatus(db: SupabaseClient, companyId: string, id: string, status: QuoteStatus): Promise<void> {
  QuoteStatusSchema.parse(status);
  const { data, error } = await db.from("quote_requests").update({ status }).eq("company_id", companyId).eq("id", id).select("id");
  if (error) throw fail("We couldn't change the status. Please try again.", error);
  if (!data?.length) throw new DashboardError("This quote no longer exists.");
}

export interface QuotePhoto {
  roomIndex: number;
  position: number;
  url: string;
}

export const SIGNED_URL_SECONDS = 600;

/** Short-lived signed URLs, created with the user's own session (storage RLS: own company only). */
export async function quotePhotoUrls(db: SupabaseClient, companyId: string, quoteId: string): Promise<QuotePhoto[]> {
  const { data: rows, error } = await db
    .from("quote_photos")
    .select("room_index, position, storage_path")
    .eq("company_id", companyId)
    .eq("quote_id", quoteId)
    .is("deleted_at", null)
    .order("room_index")
    .order("position");
  if (error) throw fail("We couldn't load the photos. Please try again.", error);
  if (!rows?.length) return [];
  const { data: signed, error: sErr } = await db.storage.from(QUOTE_PHOTOS_BUCKET).createSignedUrls(
    rows.map((r) => r.storage_path as string),
    SIGNED_URL_SECONDS,
  );
  if (sErr) throw fail("We couldn't load the photos. Please try again.", sErr);
  return rows.flatMap((r, i) => {
    const url = signed?.[i]?.signedUrl;
    return url ? [{ roomIndex: r.room_index as number, position: r.position as number, url }] : [];
  });
}

// ---- Account ---------------------------------------------------------------------------------

/** Verifies the current password, then sets the new one. */
export async function changePassword(db: SupabaseClient, email: string, currentPassword: string, newPassword: string): Promise<void> {
  const { error: authError } = await db.auth.signInWithPassword({ email, password: currentPassword });
  if (authError) throw new DashboardError("Your current password isn't right.", authError.message);
  const { error } = await db.auth.updateUser({ password: newPassword });
  if (error) {
    if (/weak|pwned|leaked|strength/i.test(error.message)) throw new DashboardError("Choose a stronger password (mix words, numbers and symbols).", error.message);
    throw fail("We couldn't change your password. Please try again.", error);
  }
}
