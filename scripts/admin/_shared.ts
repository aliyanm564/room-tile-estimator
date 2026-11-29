// Shared helpers for the admin scripts (run with tsx; they use the SECRET key from .env.local).
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin-core";
import { serverEnv } from "@/lib/supabase/env";

export function loadEnv() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
}

export function admin(): SupabaseClient {
  loadEnv();
  const env = serverEnv();
  return createAdminClient(env.url, env.secretKey);
}

export function args<T extends Record<string, { type: "string" | "boolean"; short?: string }>>(options: T) {
  return parseArgs({ options, allowPositionals: false, strict: true }).values;
}

export function fail(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

export async function findUserByEmail(db: SupabaseClient, email: string) {
  const target = email.trim().toLowerCase();
  for (let page = 1; page < 100; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) fail(`Couldn't list users: ${error.message}`);
    const u = data.users.find((x) => x.email?.toLowerCase() === target);
    if (u) return u;
    if (data.users.length < 200) return null;
  }
  return null;
}

export async function companyBySlug(db: SupabaseClient, slug: string) {
  const { data, error } = await db.from("companies").select("id, slug, name, active").eq("slug", slug).maybeSingle();
  if (error) fail(`Couldn't look up company "${slug}": ${error.message}`);
  return data as { id: string; slug: string; name: string; active: boolean } | null;
}

/** A readable random password, printed once. */
export function generatePassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return Buffer.from(bytes).toString("base64url");
}
