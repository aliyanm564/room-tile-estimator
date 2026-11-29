// npm run seed:demo [-- --owner-email demo@example.com [--password …]]
// Creates/updates "Demo Flooring Co." (slug demo-flooring) with 6 FICTIONAL products and 4 FICTIONAL
// sample quotes. Safe to re-run: matches the company by slug, products by name, and REPLACES the
// sample quotes (found by their fixed submission ids) together with their photos.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildSampleQuotes, DEMO_PRODUCTS as PRODUCTS, SAMPLE_SUBMISSION_IDS } from "@/lib/quote/sample-quotes";
import { ProductRowSchema } from "@/lib/quote/schema";
import { QUOTE_PHOTOS_BUCKET } from "@/lib/storage-buckets";
import { admin, args, companyBySlug, fail, findUserByEmail, generatePassword } from "./_shared";

const SAMPLE_PHOTO_DIR = join(__dirname, "sample-photos");

/** Deletes existing sample quotes (and their photo files), then inserts fresh ones. */
async function seedSampleQuotes(db: SupabaseClient, companyId: string, wastePct: number): Promise<number> {
  const { data: old, error: oldErr } = await db.from("quote_requests").select("id").in("submission_id", [...SAMPLE_SUBMISSION_IDS]);
  if (oldErr) fail(`Couldn't look up old sample quotes: ${oldErr.message}`);
  const oldIds = (old ?? []).map((q) => q.id as string);
  if (oldIds.length) {
    const { data: photos } = await db.from("quote_photos").select("storage_path").in("quote_id", oldIds);
    const paths = (photos ?? []).map((p) => p.storage_path as string);
    if (paths.length) {
      const { error } = await db.storage.from(QUOTE_PHOTOS_BUCKET).remove(paths);
      if (error) fail(`Couldn't remove old sample photos: ${error.message}`);
    }
    const { error } = await db.from("quote_requests").delete().in("id", oldIds);
    if (error) fail(`Couldn't remove old sample quotes: ${error.message}`);
  }

  const { data: rows, error: pErr } = await db.from("products").select("*").eq("company_id", companyId);
  if (pErr) fail(`Couldn't read demo products: ${pErr.message}`);
  const products = (rows ?? []).map((p) => ProductRowSchema.parse(p));

  for (const built of buildSampleQuotes(companyId, products, wastePct, new Date())) {
    const { data: q, error } = await db.from("quote_requests").insert(built.insert).select("id").single();
    if (error) fail(`Couldn't add sample quote "${built.sample.customerName}": ${error.message}`);
    // Backdate it (the insert trigger stamps "now"); retention stays created_at + 30 days.
    const created = built.createdAt;
    const { error: uErr } = await db
      .from("quote_requests")
      .update({
        status: built.sample.status,
        photos_status: built.photosStatus,
        created_at: created.toISOString(),
        photos_delete_after: built.insert.expected_photo_count > 0 ? new Date(created.getTime() + 30 * 24 * 3600_000).toISOString() : null,
      })
      .eq("id", q.id);
    if (uErr) fail(`Couldn't update sample quote "${built.sample.customerName}": ${uErr.message}`);

    for (const [roomIndex, room] of built.sample.rooms.entries()) {
      for (const [position, file] of room.photoFiles.entries()) {
        const path = `${companyId}/${q.id}/${roomIndex}-${position}.jpg`;
        const bytes = readFileSync(join(SAMPLE_PHOTO_DIR, file));
        const { error: upErr } = await db.storage.from(QUOTE_PHOTOS_BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: true });
        if (upErr) fail(`Couldn't upload sample photo ${file}: ${upErr.message}`);
        const { error: rowErr } = await db.from("quote_photos").insert({ quote_id: q.id, company_id: companyId, room_index: roomIndex, position, storage_path: path, bytes: bytes.byteLength });
        if (rowErr) fail(`Couldn't record sample photo ${file}: ${rowErr.message}`);
      }
    }
  }
  return SAMPLE_SUBMISSION_IDS.length;
}
const DEMO_SLUG = "demo-flooring";



async function main() {
  const a = args({ "owner-email": { type: "string" }, password: { type: "string" } });
  const db = admin();

  let company = await companyBySlug(db, DEMO_SLUG);
  const fields = { name: "Demo Flooring Co.", waste_pct: 0.1, daily_analysis_limit: 50, contact_email: "hello@demo-flooring.example", contact_phone: "555-0100", active: true };
  if (company) {
    const { error } = await db.from("companies").update(fields).eq("id", company.id);
    if (error) fail(`Couldn't update the demo company: ${error.message}`);
  } else {
    const { data, error } = await db.from("companies").insert({ slug: DEMO_SLUG, ...fields }).select("id, slug, name, active").single();
    if (error) fail(`Couldn't create the demo company: ${error.message}`);
    company = data;
  }

  const { data: existing, error: listError } = await db.from("products").select("id, name").eq("company_id", company!.id);
  if (listError) fail(`Couldn't read demo products: ${listError.message}`);
  for (const [i, p] of PRODUCTS.entries()) {
    const row: Record<string, unknown> = { ...p, company_id: company!.id, sort_order: i, active: true };
    const match = existing?.find((e) => e.name === p.name);
    const { error } = match ? await db.from("products").update(row).eq("id", match.id) : await db.from("products").insert(row);
    if (error) fail(`Couldn't save "${p.name}": ${error.message}`);
  }
  console.log(`✓ Demo company "${fields.name}" (slug ${DEMO_SLUG}) with ${PRODUCTS.length} products.`);
  const samples = await seedSampleQuotes(db, company!.id, fields.waste_pct);
  console.log(`✓ ${samples} sample quotes (replaced any previous ones).`);

  if (a["owner-email"]) {
    let user = await findUserByEmail(db, a["owner-email"]);
    let password: string | null = null;
    if (!user) {
      password = a.password ?? generatePassword();
      const { data, error } = await db.auth.admin.createUser({ email: a["owner-email"], password, email_confirm: true });
      if (error) fail(`Couldn't create the demo user: ${error.message}`);
      user = data.user;
    }
    const { error } = await db.from("company_members").upsert({ company_id: company!.id, user_id: user!.id, role: "owner" }, { onConflict: "company_id,user_id" });
    if (error) fail(`Couldn't attach the demo user: ${error.message}`);
    console.log(`✓ ${a["owner-email"]} is the owner of the demo company.${password && !a.password ? ` Password (shown once): ${password}` : ""}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
