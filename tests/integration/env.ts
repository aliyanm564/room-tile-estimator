// Loads .env.local and refuses to run unless it points at the DEV project named in
// SUPABASE_DEV_PROJECT_REF (so these tests can never touch a production project by mistake).
import { existsSync } from "node:fs";

export function loadIntegrationEnv() {
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");
  const ref = process.env.SUPABASE_DEV_PROJECT_REF?.trim();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!ref) throw new Error("Set SUPABASE_DEV_PROJECT_REF in .env.local to your DEV project's ref before running integration tests.");
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is missing or not a URL.");
  }
  if (host !== `${ref}.supabase.co`) {
    throw new Error(`Refusing to run: NEXT_PUBLIC_SUPABASE_URL (${host}) is not the dev project ${ref}.supabase.co.`);
  }
  // Never call the real Anthropic API from tests.
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_AUTH_TOKEN;
  process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";
}
