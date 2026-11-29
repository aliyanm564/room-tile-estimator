// GET or POST /api/admin/cleanup-photos with `Authorization: Bearer <CRON_SECRET>`.
// GET is accepted because schedulers like Vercel Cron send GET with that header.
import type { SupabaseClient } from "@supabase/supabase-js";
import { runCleanup } from "../cleanup";
import { errorResponse } from "../http";
import { safeEqual } from "../signing";

export function isAuthorizedCron(request: Request, cronSecret: string | undefined): boolean {
  if (!cronSecret || cronSecret.length < 32) return false;
  const header = request.headers.get("authorization") ?? "";
  return safeEqual(header, `Bearer ${cronSecret}`);
}

export async function handleCleanup(request: Request, admin: () => SupabaseClient, cronSecret: string | undefined, now: Date): Promise<Response> {
  if (!cronSecret || cronSecret.length < 32) {
    console.error("[cleanup] CRON_SECRET is missing or shorter than 32 characters");
    return errorResponse("not_configured", "Cleanup isn't configured.", 500);
  }
  if (!isAuthorizedCron(request, cronSecret)) return errorResponse("unauthorized", "Not allowed.", 401);
  try {
    return Response.json(await runCleanup(admin(), now));
  } catch (e) {
    console.error("[cleanup] failed", e);
    return errorResponse("cleanup_failed", "Cleanup failed; see the server log.", 500);
  }
}
