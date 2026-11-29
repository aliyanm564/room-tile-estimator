// Photo retention cleanup, protected by CRON_SECRET (Authorization: Bearer <secret>).
import { connection } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { handleCleanup } from "@/lib/server/handlers/cleanup";

async function run(request: Request): Promise<Response> {
  await connection();
  return handleCleanup(request, getAdminClient, process.env.CRON_SECRET, new Date());
}

export const GET = run;
export const POST = run;
