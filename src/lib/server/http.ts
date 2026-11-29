import { AnalysisError } from "@/lib/ai";
import { UserFacingError } from "@/lib/errors";
import { RateLimitError } from "@/lib/rate-limit/consume";

export const errorResponse = (code: string, message: string, status: number, headers?: HeadersInit) =>
  Response.json({ error: { code, message } }, { status, headers });

/** Friendly JSON error for anything thrown by a handler; never leaks internals. */
export function toErrorResponse(e: unknown, where: string): Response {
  if (e instanceof RateLimitError) {
    console.warn(`[${where}] ${e.message}`);
    return errorResponse(e.code, e.userMessage, 429, { "Retry-After": String(e.retryAfter) });
  }
  if (e instanceof UserFacingError) {
    if (e instanceof AnalysisError) console.error(`[${where}] ${e.code}: ${e.message}`);
    return errorResponse(e.code, e.userMessage, e.status);
  }
  console.error(`[${where}] unexpected error`, e);
  return errorResponse("internal_error", "Something went wrong on our side. Please try again.", 500);
}

export const companyNotFound = () =>
  errorResponse("company_not_found", "We couldn't find this flooring company. Please check the link you were given.", 404);
