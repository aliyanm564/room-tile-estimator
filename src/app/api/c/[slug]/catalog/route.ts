// GET /api/c/[slug]/catalog: public company info + active products with prices.
import { connection } from "next/server";
import { getServerDeps } from "@/lib/server/deps";
import { handleCatalog } from "@/lib/server/handlers/catalog";

export async function GET(_request: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection(); // always request-time: prices change
  const { slug } = await ctx.params;
  return handleCatalog(slug, getServerDeps());
}
