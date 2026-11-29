// GET /api/c/[slug]/sample-home: the demo company's sample rooms, with analyses signed for it.
// Any other company gets the friendly 404: the server never signs sample fixtures for them.
import { SAMPLE_HOME } from "@/lib/quote/sample-home";
import { SlugSchema } from "@/lib/quote/schema";
import { demoCompanySlug } from "@/lib/supabase/env";
import { companyNotFound, toErrorResponse } from "../http";
import { signAnalysis } from "../signing";
import type { ServerDeps } from "../deps";

export interface SampleHomeResponse {
  rooms: { name: string; walls: { longerFt: number | null; shorterFt: number | null }; analysisToken: { json: string; signature: string } | null }[];
}

export async function handleSampleHome(slugRaw: string, deps: ServerDeps, demoSlug = demoCompanySlug()): Promise<Response> {
  try {
    const slug = SlugSchema.safeParse(slugRaw);
    if (!slug.success || slug.data !== demoSlug) return companyNotFound();
    const company = await deps.repo.findActiveCompanyBySlug(slug.data);
    if (!company) return companyNotFound();
    const body: SampleHomeResponse = {
      rooms: SAMPLE_HOME.map((room) => {
        if (!room.analysis) return { name: room.name, walls: room.walls, analysisToken: null };
        const json = JSON.stringify(room.analysis);
        return { name: room.name, walls: room.walls, analysisToken: { json, signature: signAnalysis(deps.env.signingSecret, company.id, json) } };
      }),
    };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return toErrorResponse(e, "api/c/sample-home");
  }
}
