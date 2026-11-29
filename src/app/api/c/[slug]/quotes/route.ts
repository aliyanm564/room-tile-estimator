// POST /api/c/[slug]/quotes: submit a quote request (totals recomputed server-side).
import { getServerDeps } from "@/lib/server/deps";
import { handleSubmitQuote } from "@/lib/server/handlers/quotes";

export async function POST(request: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const { slug } = await ctx.params;
  return handleSubmitQuote(request, slug, getServerDeps());
}
