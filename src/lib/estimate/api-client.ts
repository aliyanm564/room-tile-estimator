// Browser-side client for POST /api/estimate. Never shows raw errors: the server already sends a
// plain-language message; if it can't (network down, proxy error page, timeout), we fall back to
// a friendly message for the error code or HTTP status.

import type { KnownMeasurement, RoomAnalysis } from "@/lib/ai/schema";
import type { PreparedPhoto } from "@/lib/images/shrink-client";

/** Friendly fallback for EVERY error code the server can return (a test enforces this). */
export const API_ERROR_MESSAGES: Record<string, string> = {
  // input / photos
  no_images: "Add at least one photo of the room.",
  too_many_images: "You can send up to 6 photos per room.",
  file_too_large: "One of the photos is too large. Each photo must be 20MB or smaller.",
  unreadable_image: "One of the photos couldn't be read. Try taking or choosing it again.",
  unsupported_format: "One of the files isn't a supported photo type. Use JPEG, PNG, WebP, or HEIC photos.",
  heic_conversion_failed: "An iPhone (HEIC) photo couldn't be converted. Try sharing it as a JPEG instead.",
  file_not_found: "One of the photos couldn't be found. Try choosing it again.",
  invalid_known_measurement: "The wall measurement doesn't look right. Check it and try again.",
  invalid_request: "The photos couldn't be sent. Please try again.",
  // AI service
  missing_api_key: "Photo analysis isn't set up on this server yet. You can still measure both walls.",
  auth_failed: "Photo analysis isn't available right now. You can still measure both walls.",
  unknown_model: "Photo analysis isn't available right now. You can still measure both walls.",
  rate_limited: "The photo analyzer is busy. Please try again in a minute.",
  timeout: "Analyzing the photos took too long. Please try again, maybe with fewer photos.",
  connection_failed: "The server couldn't reach the photo analyzer. Please try again in a minute.",
  ai_unavailable: "The photo analyzer is temporarily unavailable. Please try again in a few minutes.",
  ai_failed: "Something went wrong analyzing the photos. Please try again.",
  invalid_output: "The photo analyzer returned a result we couldn't use. Please try again.",
  refused: "The photo analyzer couldn't process these photos. Try different photos of the room.",
  internal_error: "Something went wrong on our side. Please try again.",
  // company links and quote requests
  company_not_found: "We couldn't find this flooring company. Please check the link you were given.",
  invalid_quote: "Some of the quote details are missing or invalid. Please check the form and try again.",
  product_unavailable: "That flooring option is no longer available. Please choose another one.",
  analysis_invalid: "A room's photo measurement couldn't be verified. Please measure that room again.",
  room_incomplete: "A room needs photos or measurements before you can request a quote.",
  quote_not_found: "We couldn't find this quote request.",
  upload_expired: "The time to add photos to this quote has passed. The company has your quote without these photos.",
  upload_forbidden: "This photo upload isn't allowed. Please reload the page and try again.",
  invalid_room: "This room doesn't have photos to upload.",
  photo_count_mismatch: "The number of photos didn't match. Please try again.",
  // admin / server setup
  not_configured: "This feature isn't set up on the server yet.",
  unauthorized: "Not allowed.",
  cleanup_failed: "Cleanup failed; see the server log.",
  // client-side only
  network_error: "Couldn't reach the server. Check your internet connection and try again.",
  client_timeout: "Analyzing the photos took too long. Please try again, maybe with fewer photos.",
};

function messageForStatus(status: number): { code: string; message: string } {
  if (status === 413) return { code: "file_too_large", message: API_ERROR_MESSAGES.file_too_large };
  if (status === 429) return { code: "rate_limited", message: API_ERROR_MESSAGES.rate_limited };
  if (status === 504) return { code: "timeout", message: API_ERROR_MESSAGES.timeout };
  if (status >= 500) return { code: "ai_unavailable", message: API_ERROR_MESSAGES.ai_unavailable };
  return { code: "internal_error", message: API_ERROR_MESSAGES.internal_error };
}

export class EstimateApiError extends Error {
  constructor(
    readonly code: string,
    /** Plain-language message, safe to show. */
    message: string,
  ) {
    super(message);
    this.name = "EstimateApiError";
  }
}

/** Every call costs money, so the client gives up after this long rather than waiting forever. */
export const CLIENT_TIMEOUT_MS = 200_000;

export interface TransportOptions {
  timeoutMs: number;
  /** 0..1 as the request body uploads. */
  onUploadProgress?: (fraction: number) => void;
}

/** Sends the form; resolves with the status and body text. Rejects with kind "network" | "timeout". */
export type Transport = (url: string, form: FormData, opts: TransportOptions) => Promise<{ status: number; text: string }>;

export class TransportError extends Error {
  constructor(readonly kind: "network" | "timeout") {
    super(kind);
  }
}

/** XMLHttpRequest transport: unlike fetch, it reports upload progress. */
export const xhrTransport: Transport = (url, form, { timeoutMs, onUploadProgress }) =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.timeout = timeoutMs;
    if (onUploadProgress) {
      xhr.upload.onprogress = (e) => e.lengthComputable && onUploadProgress(e.loaded / e.total);
      xhr.upload.onload = () => onUploadProgress(1);
    }
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
    xhr.onerror = () => reject(new TransportError("network"));
    xhr.ontimeout = () => reject(new TransportError("timeout"));
    xhr.send(form);
  });

/** Error body → EstimateApiError with the server's friendly message (or our fallback). */
function errorFrom(status: number, body: unknown): EstimateApiError {
  const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
  const code = typeof err?.code === "string" ? err.code : null;
  const serverMessage = typeof err?.message === "string" && err.message.trim() ? err.message : null;
  if (code && serverMessage) return new EstimateApiError(code, serverMessage);
  if (code && API_ERROR_MESSAGES[code]) return new EstimateApiError(code, API_ERROR_MESSAGES[code]);
  const fallback = messageForStatus(status);
  return new EstimateApiError(fallback.code, fallback.message);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null; // e.g. an HTML error page from a proxy
  }
}

/** POSTs a form with progress; returns the parsed JSON body or throws a friendly EstimateApiError. */
export async function postForm<T>(url: string, form: FormData, opts: { transport?: Transport; timeoutMs?: number; onUploadProgress?: (fraction: number) => void } = {}): Promise<T> {
  let res: { status: number; text: string };
  try {
    res = await (opts.transport ?? xhrTransport)(url, form, { timeoutMs: opts.timeoutMs ?? CLIENT_TIMEOUT_MS, onUploadProgress: opts.onUploadProgress });
  } catch (e) {
    throw e instanceof TransportError && e.kind === "timeout"
      ? new EstimateApiError("client_timeout", API_ERROR_MESSAGES.client_timeout)
      : new EstimateApiError("network_error", API_ERROR_MESSAGES.network_error);
  }
  const body = parse(res.text);
  if (res.status < 200 || res.status >= 300) throw errorFrom(res.status, body);
  if (!body || typeof body !== "object") throw new EstimateApiError("internal_error", API_ERROR_MESSAGES.internal_error);
  return body as T;
}

/** JSON request (GET or POST) with the same friendly errors. */
export async function requestJson<T>(url: string, init: { method?: "GET" | "POST"; body?: unknown; fetchImpl?: typeof fetch } = {}): Promise<T> {
  let res: Response;
  try {
    res = await (init.fetchImpl ?? fetch)(url, {
      method: init.method ?? "GET",
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new EstimateApiError("network_error", API_ERROR_MESSAGES.network_error);
  }
  const body = parse(await res.text());
  if (!res.ok) throw errorFrom(res.status, body);
  if (!body || typeof body !== "object") throw new EstimateApiError("internal_error", API_ERROR_MESSAGES.internal_error);
  return body as T;
}

export interface SignedAnalysis {
  analysis: RoomAnalysis;
  analysisToken: { json: string; signature: string };
}

/** POST /api/c/<slug>/analyze: photos (+ optional known wall) → a signed analysis. */
export async function requestAnalysis(
  slug: string,
  photos: PreparedPhoto[],
  knownMeasurement?: KnownMeasurement,
  opts: { transport?: Transport; timeoutMs?: number; roomName?: string; onUploadProgress?: (fraction: number) => void } = {},
): Promise<SignedAnalysis> {
  const form = new FormData();
  for (const p of photos) form.append("images", p.file, p.name);
  if (photos.some((p) => p.lensHint)) form.append("lensHints", JSON.stringify(photos.map((p) => p.lensHint)));
  if (knownMeasurement) form.append("knownMeasurement", JSON.stringify(knownMeasurement));
  if (opts.roomName) form.append("roomName", opts.roomName);
  const body = await postForm<Partial<SignedAnalysis>>(`/api/c/${encodeURIComponent(slug)}/analyze`, form, opts);
  if (!body.analysis || !body.analysisToken?.json || !body.analysisToken.signature) {
    throw new EstimateApiError("internal_error", API_ERROR_MESSAGES.internal_error);
  }
  return body as SignedAnalysis;
}

/** POST /api/c/<slug>/quotes/<id>/photos: one room's photos with the upload token. */
export function uploadRoomPhotos(
  slug: string,
  quoteId: string,
  token: string,
  roomIndex: number,
  files: { blob: Blob; name: string }[],
  opts: { transport?: Transport; onUploadProgress?: (fraction: number) => void } = {},
): Promise<{ uploaded: number; photosStatus: string }> {
  const form = new FormData();
  form.append("token", token);
  form.append("roomIndex", String(roomIndex));
  for (const f of files) form.append("images", f.blob, f.name);
  return postForm(`/api/c/${encodeURIComponent(slug)}/quotes/${encodeURIComponent(quoteId)}/photos`, form, { ...opts, timeoutMs: 120_000 });
}
