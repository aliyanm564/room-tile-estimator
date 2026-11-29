// POST /api/c/[slug]/analyze: photos → AI room analysis (rate-limited), signed for quote submission.
import { getServerDeps } from "@/lib/server/deps";
import { handleCompanyAnalyze } from "@/lib/server/handlers/analyze";

export async function POST(request: Request, ctx: { params: Promise<{ slug: string }> }): Promise<Response> {
  const { slug } = await ctx.params;
  return handleCompanyAnalyze(request, slug, getServerDeps());
}
