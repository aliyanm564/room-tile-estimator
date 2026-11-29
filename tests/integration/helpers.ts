import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RoomAnalyzer } from "@/lib/ai";
import { createSupabaseRepo, QUOTE_PHOTOS_BUCKET } from "@/lib/server/repo";
import type { ServerDeps } from "@/lib/server/deps";
import { createAdminClient } from "@/lib/supabase/admin-core";
import { serverEnv } from "@/lib/supabase/env";

export const PREFIX = "it-";
export const TEST_EMAIL_DOMAIN = "example.com";
export const rand = () => randomBytes(4).toString("hex");

export function adminDb(): SupabaseClient {
  const env = serverEnv();
  return createAdminClient(env.url, env.secretKey);
}

/** A client with the PUBLISHABLE key and no session = an anonymous customer. */
export function anonDb(): SupabaseClient {
  const env = serverEnv();
  return createClient(env.url, env.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function createTestCompany(db: SupabaseClient, over: Record<string, unknown> = {}) {
  const slug = `${PREFIX}${rand()}`;
  const { data, error } = await db
    .from("companies")
    .insert({ slug, name: `Test Co ${slug}`, waste_pct: 0.1, daily_analysis_limit: 50, ...over })
    .select("id, slug, name")
    .single();
  if (error) throw new Error(`createTestCompany: ${error.message}`);
  return data as { id: string; slug: string; name: string };
}

export async function createTestProduct(db: SupabaseClient, companyId: string, over: Record<string, unknown> = {}) {
  const { data, error } = await db
    .from("products")
    .insert({ company_id: companyId, name: `Oak ${rand()}`, type: "hardwood", sqft_per_box: 20, material_price_per_sqft: 5, install_price_per_sqft: 3, ...over })
    .select("id")
    .single();
  if (error) throw new Error(`createTestProduct: ${error.message}`);
  return data.id as string;
}

/** Creates a confirmed user attached to a company and returns a client logged in as them. */
export async function createTestMember(db: SupabaseClient, companyId: string, role: "owner" | "staff" = "owner") {
  const email = `${PREFIX}${rand()}@${TEST_EMAIL_DOMAIN}`;
  const password = `Pw-${randomBytes(12).toString("hex")}`;
  const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw new Error(`createUser: ${error.message}`);
  const { error: mErr } = await db.from("company_members").insert({ company_id: companyId, user_id: data.user.id, role });
  if (mErr) throw new Error(`company_members: ${mErr.message}`);
  const client = anonDb();
  const { error: sErr } = await client.auth.signInWithPassword({ email, password });
  if (sErr) throw new Error(`signIn: ${sErr.message}`);
  return { client, userId: data.user.id, email };
}

export function integrationDeps(analyzer?: RoomAnalyzer, limits: Partial<ServerDeps["env"]["limits"]> = {}): ServerDeps {
  const env = serverEnv();
  return {
    repo: createSupabaseRepo(adminDb()),
    analyzer: analyzer ?? { analyzeRoom: async () => { throw new Error("no analyzer in this test"); } },
    env: { ...env, limits: { ...env.limits, ...limits } },
    now: () => new Date(),
    rateLimitNamespace: `${PREFIX}${rand()}:`,
  };
}

/** Deletes every it-* company (with its quotes, photos, products, members) and it-* user. */
export async function sweepTestData(): Promise<{ companies: number; users: number; files: number }> {
  const db = adminDb();
  let files = 0;
  const { data: companies, error } = await db.from("companies").select("id").like("slug", `${PREFIX}%`);
  if (error) throw new Error(`sweep: ${error.message}`);
  for (const c of companies ?? []) {
    const { data: photos } = await db.from("quote_photos").select("storage_path").eq("company_id", c.id).is("deleted_at", null);
    const paths = (photos ?? []).map((p) => p.storage_path as string);
    if (paths.length) {
      await db.storage.from(QUOTE_PHOTOS_BUCKET).remove(paths);
      files += paths.length;
    }
    await db.from("quote_requests").delete().eq("company_id", c.id); // photos rows cascade
    await db.from("companies").delete().eq("id", c.id); // products, members, analysis_log cascade
  }
  let users = 0;
  for (let page = 1; page < 50; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 200 });
    const batch = data?.users ?? [];
    for (const u of batch) {
      if (u.email?.startsWith(PREFIX) && u.email.endsWith(`@${TEST_EMAIL_DOMAIN}`)) {
        await db.auth.admin.deleteUser(u.id);
        users++;
      }
    }
    if (batch.length < 200) break;
  }
  return { companies: companies?.length ?? 0, users, files };
}
