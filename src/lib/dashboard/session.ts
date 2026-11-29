// The logged-in dashboard user, once per request (React cache). Request-time only (connection()),
// verified with getClaims(); all data access goes through this user's own session (RLS).
import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { getMembership, type DashboardContext } from "./data";

export const getDashboard = cache(async () => {
  await connection();
  const db = await createServerSupabase();
  const { data } = await db.auth.getClaims();
  const userId = data?.claims?.sub;
  if (typeof userId !== "string") redirect("/login");
  const email = typeof data?.claims?.email === "string" ? data.claims.email : "";
  const membership = await getMembership(db, userId);
  const ctx: DashboardContext | null = membership ? { userId, email, ...membership } : null;
  return { db, ctx, userId, email };
});

/** Like getDashboard, but sends users without a company to the main dashboard page (which explains). */
export async function requireCompany() {
  const d = await getDashboard();
  if (!d.ctx) redirect("/company");
  return { db: d.db, ctx: d.ctx };
}
