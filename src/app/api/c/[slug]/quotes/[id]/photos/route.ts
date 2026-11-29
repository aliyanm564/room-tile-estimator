// POST /api/c/[slug]/quotes/[id]/photos: one room's photos, with the upload token from submission.
import { getServerDeps } from "@/lib/server/deps";
import { handleUploadPhotos } from "@/lib/server/handlers/quotes";

export async function POST(request: Request, ctx: { params: Promise<{ slug: string; id: string }> }): Promise<Response> {
  const { slug, id } = await ctx.params;
  return handleUploadPhotos(request, slug, id, getServerDeps());
}
