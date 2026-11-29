// Browser Supabase client: publishable key + the logged-in user's session cookie, so row-level
// security applies. Used for uploading images straight to Storage (no server body-size limits).
"use client";
import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "./env";

let client: ReturnType<typeof createBrowserClient> | undefined;

export function getBrowserSupabase() {
  if (!client) {
    const { url, publishableKey } = publicEnv();
    client = createBrowserClient(url, publishableKey);
  }
  return client;
}
