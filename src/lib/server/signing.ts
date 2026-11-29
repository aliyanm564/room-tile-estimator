// HMAC signatures with APP_SIGNING_SECRET (server-only; never import from client code).
// Each use has its own prefix ("domain separation") so a signature for one purpose can't be
// replayed as another.
import { createHmac, timingSafeEqual } from "node:crypto";

function hmac(secret: string, purpose: string, ...parts: string[]): string {
  const h = createHmac("sha256", secret);
  h.update(purpose);
  for (const p of parts) h.update(`\u0000${p}`);
  return h.digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Signs an analysis our server produced for a company, over the EXACT JSON text the browser keeps.
 * At quote submission the signature proves the AI measurements weren't edited in the browser.
 */
export function signAnalysis(secret: string, companyId: string, analysisJson: string): string {
  return hmac(secret, "analysis:v1", companyId, analysisJson);
}

export function verifyAnalysis(secret: string, companyId: string, analysisJson: string, signature: string): boolean {
  return safeEqual(signAnalysis(secret, companyId, analysisJson), signature);
}

/** Short-lived token allowing photo uploads for one quote until `expiresAt` (ms since epoch). */
export function signUploadToken(secret: string, quoteId: string, companyId: string, expiresAt: number): string {
  return `${expiresAt}.${hmac(secret, "upload:v1", quoteId, companyId, String(expiresAt))}`;
}

export type UploadTokenCheck = "ok" | "invalid" | "expired";

export function verifyUploadToken(secret: string, token: string, quoteId: string, companyId: string, now: number): UploadTokenCheck {
  const dot = token.indexOf(".");
  if (dot <= 0) return "invalid";
  const expiresAt = Number(token.slice(0, dot));
  if (!Number.isSafeInteger(expiresAt)) return "invalid";
  if (!safeEqual(signUploadToken(secret, quoteId, companyId, expiresAt), token)) return "invalid";
  return now > expiresAt ? "expired" : "ok";
}

/** Salted hash of an IP for rate-limit buckets: raw IPs are never stored. */
export function hashIp(secret: string, ip: string): string {
  return hmac(secret, "ip:v1", ip).slice(0, 22);
}

/**
 * The client IP. On a host behind a proxy (Vercel etc.) the first x-forwarded-for entry is the
 * client; verify this for the chosen host in the deployment phase. Locally it's usually missing.
 */
export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  const first = fwd?.split(",")[0]?.trim();
  return first || headers.get("x-real-ip")?.trim() || "unknown";
}
