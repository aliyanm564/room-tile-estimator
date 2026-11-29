// AI room analysis behind rate limits:
//   POST /api/c/[slug]/analyze  (company link; per-IP/hour + per-company/day + global/day)
//   POST /api/estimate          (the original local app; per-IP/hour + global/day)
// Limits are checked (and counted) BEFORE the AI call; an attempt counts even if the AI then fails,
// because the API cost is already spent.
import { analyzeRoomPhotos, type RoomAnalysis } from "@/lib/ai";
import { UserFacingError } from "@/lib/errors";
import { throwIfBlocked } from "@/lib/rate-limit/consume";
import { analysisChecks } from "@/lib/rate-limit/limits";
import { SlugSchema, type CompanyRow } from "@/lib/quote/schema";
import { parseAnalysisForm, readForm } from "../analysis-form";
import { companyNotFound, toErrorResponse } from "../http";
import { clientIp, hashIp, signAnalysis } from "../signing";
import type { ServerDeps } from "../deps";

async function runAnalysis(request: Request, deps: ServerDeps, company: CompanyRow | null): Promise<RoomAnalysis> {
  const form = await readForm(request);
  const { inputs, roomName, knownMeasurement } = await parseAnalysisForm(form); // validate before counting

  const checks = analysisChecks({
    namespace: deps.rateLimitNamespace,
    ipHash: hashIp(deps.env.signingSecret, clientIp(request.headers)),
    companyId: company?.id ?? null,
    companyDailyLimit: company?.daily_analysis_limit ?? null,
    ipPerHour: deps.env.limits.ipAnalysesPerHour,
    globalPerDay: deps.env.limits.globalAnalysesPerDay,
  });
  throwIfBlocked(await deps.repo.consumeRateLimits(checks, deps.now()));

  const route = company ? "company" : "legacy";
  const started = Date.now();
  try {
    const analysis = await analyzeRoomPhotos(inputs, { roomName, knownMeasurement }, deps.analyzer);
    await deps.repo.logAnalysis({
      company_id: company?.id ?? null,
      route,
      ok: true,
      error_code: null,
      model: analysis.meta.model,
      prompt_version: analysis.meta.promptVersion,
      input_tokens: analysis.meta.inputTokens,
      output_tokens: analysis.meta.outputTokens,
      estimated_cost_usd: analysis.meta.estimatedCostUsd,
      duration_ms: analysis.meta.durationMs,
    });
    return analysis;
  } catch (e) {
    await deps.repo.logAnalysis({
      company_id: company?.id ?? null,
      route,
      ok: false,
      error_code: e instanceof UserFacingError ? e.code : "internal_error",
      model: null,
      prompt_version: null,
      input_tokens: null,
      output_tokens: null,
      estimated_cost_usd: null,
      duration_ms: Date.now() - started,
    });
    throw e;
  }
}

/** Response: { analysis, analysisToken: { json, signature } }. The browser keeps `json` verbatim and
 *  sends it back with the signature when submitting a quote. */
export async function handleCompanyAnalyze(request: Request, slugRaw: string, deps: ServerDeps): Promise<Response> {
  try {
    const slug = SlugSchema.safeParse(slugRaw);
    if (!slug.success) return companyNotFound();
    const company = await deps.repo.findActiveCompanyBySlug(slug.data);
    if (!company) return companyNotFound();
    const analysis = await runAnalysis(request, deps, company);
    const json = JSON.stringify(analysis);
    return Response.json({ analysis, analysisToken: { json, signature: signAnalysis(deps.env.signingSecret, company.id, json) } });
  } catch (e) {
    return toErrorResponse(e, "api/c/analyze");
  }
}

/** The original endpoint: same response as before (the RoomAnalysis), now rate-limited. */
export async function handleLegacyEstimate(request: Request, deps: ServerDeps): Promise<Response> {
  try {
    return Response.json(await runAnalysis(request, deps, null));
  } catch (e) {
    return toErrorResponse(e, "api/estimate");
  }
}
