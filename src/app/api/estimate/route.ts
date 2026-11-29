// POST /api/estimate: the original local app's endpoint (multipart; see src/lib/server/analysis-form.ts).
// Returns RoomAnalysis JSON, or { error: { code, message } } with a plain-language message.
// Rate-limited per IP per hour and globally per day (it's billed to our API key).
import { getServerDeps } from "@/lib/server/deps";
import { handleLegacyEstimate } from "@/lib/server/handlers/analyze";

export async function POST(request: Request): Promise<Response> {
  return handleLegacyEstimate(request, getServerDeps());
}
