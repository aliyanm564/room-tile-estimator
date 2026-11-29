// GET /api/c/[slug]/sample-home: demo company only (DEMO_COMPANY_SLUG, default "demo-flooring").
import { connection } from "next/server";
import { getServerDeps } from "@/lib/server/deps";
import { handleSampleHome } from "@/lib/server/handlers/sample-home";

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  return handleSampleHome(slug, getServerDeps());
}
