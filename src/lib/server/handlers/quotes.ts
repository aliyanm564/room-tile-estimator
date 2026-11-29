// Quote requests from customers (no account):
//   POST /api/c/[slug]/quotes                 JSON: contact, consent, rooms, productId, submissionId
//   POST /api/c/[slug]/quotes/[id]/photos     multipart, ONE room per request: token, roomIndex, images
//
// The quote is created first (snapshot of rooms, product and totals, all recomputed here), then the
// browser uploads each room's photos with a short-lived token. Splitting keeps every request well
// under hosting body limits (~4.5MB on Vercel). Uploads must finish within UPLOAD_WINDOW_MS; after
// that the cleanup job marks the quote "incomplete" (some photos missing) and the quote stays valid.

import { randomUUID } from "node:crypto";
import type { ResultRange } from "@/types";
import { isSampleHomeAnalysis } from "@/lib/quote/sample-home";
import type { RoomAnalysis } from "@/lib/ai/schema";
import { UserFacingError } from "@/lib/errors";
import { preprocessImages } from "@/lib/images/preprocess";
import { AnalysisSchema } from "@/lib/ai/analysis-schema";
import { priceQuote, productSnapshot, type PricingRoom } from "@/lib/quote/pricing";
import { firstIssueMessage, isHoneypotTripped, QuoteSubmissionSchema, SlugSchema, type QuoteSubmission } from "@/lib/quote/schema";
import { throwIfBlocked } from "@/lib/rate-limit/consume";
import { quoteChecks } from "@/lib/rate-limit/limits";
import { readForm } from "../analysis-form";
import { companyNotFound, errorResponse, toErrorResponse } from "../http";
import type { QuoteInsert, StoredQuote } from "../repo";
import { clientIp, hashIp, signUploadToken, verifyAnalysis, verifyUploadToken } from "../signing";
import type { ServerDeps } from "../deps";

export const UPLOAD_WINDOW_MS = 60 * 60 * 1000;

/** What the server SAVED, for the customer's confirmation screen (may differ from what was shown). */
export interface QuoteSummary {
  roomCount: number;
  areaSqft: ResultRange | null;
  totalCost: ResultRange | null;
  productName: string | null;
  isSample: boolean;
}

export interface QuoteCreatedResponse {
  quoteId: string;
  summary: QuoteSummary;
  /** Null when the quote has no photos. */
  uploadToken: string | null;
  uploadExpiresAt: string | null;
  /** Room indexes whose photos the browser should upload next. */
  roomsAwaitingPhotos: number[];
}

/** Storage path inside the private quote-photos bucket. The first folder is the company id (RLS). */
export const photoPath = (companyId: string, quoteId: string, roomIndex: number, position: number) =>
  `${companyId}/${quoteId}/${roomIndex}-${position}.jpg`;

function createdResponse(q: StoredQuote, deps: ServerDeps, uploadedRooms: Set<number> = new Set()): QuoteCreatedResponse {
  const expiresAt = q.createdAt.getTime() + UPLOAD_WINDOW_MS;
  const awaiting = q.roomPhotoCounts.flatMap((n, i) => (n > 0 && !uploadedRooms.has(i) ? [i] : []));
  const canUpload = q.expectedPhotoCount > 0 && deps.now().getTime() <= expiresAt;
  const t = q.totals as { areaSqft?: ResultRange; totalCost?: ResultRange; sample?: boolean };
  return {
    quoteId: q.id,
    summary: {
      roomCount: q.roomPhotoCounts.length,
      areaSqft: t.areaSqft ?? null,
      totalCost: t.totalCost ?? null,
      productName: q.productName,
      isSample: t.sample === true,
    },
    uploadToken: canUpload ? signUploadToken(deps.env.signingSecret, q.id, q.companyId, expiresAt) : null,
    uploadExpiresAt: canUpload ? new Date(expiresAt).toISOString() : null,
    roomsAwaitingPhotos: canUpload ? awaiting : [],
  };
}

/** Verifies each room's analysis signature and parses it. Throws a friendly error naming the room. */
function verifiedRooms(sub: QuoteSubmission, companyId: string, secret: string): (PricingRoom & { photoCount: number })[] {
  return sub.rooms.map((room) => {
    let analysis: RoomAnalysis | null = null;
    if (room.analysis) {
      const reMeasure = new UserFacingError(
        "analysis_invalid",
        `The photo measurement for "${room.name}" couldn't be verified. Please measure that room again and resubmit.`,
        400,
      );
      if (!verifyAnalysis(secret, companyId, room.analysis.json, room.analysis.signature)) throw reMeasure;
      let raw: unknown;
      try {
        raw = JSON.parse(room.analysis.json);
      } catch {
        throw reMeasure;
      }
      const parsed = AnalysisSchema.safeParse(raw);
      if (!parsed.success) throw reMeasure;
      analysis = parsed.data as unknown as RoomAnalysis;
    }
    return { name: room.name, walls: room.walls, analysis, areaEdits: room.areaEdits, photoCount: room.photoCount };
  });
}

export async function handleSubmitQuote(request: Request, slugRaw: string, deps: ServerDeps): Promise<Response> {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return errorResponse("invalid_request", "Send the quote request as JSON.", 400);
    }

    // Bots fill in the hidden field. Pretend it worked; store nothing.
    if (isHoneypotTripped(body)) {
      console.warn("[api/c/quotes] honeypot tripped; ignored");
      const summary: QuoteSummary = { roomCount: 0, areaSqft: null, totalCost: null, productName: null, isSample: false };
      return Response.json({ quoteId: randomUUID(), summary, uploadToken: null, uploadExpiresAt: null, roomsAwaitingPhotos: [] } satisfies QuoteCreatedResponse, {
        status: 201,
      });
    }

    const parsed = QuoteSubmissionSchema.safeParse(body);
    if (!parsed.success) return errorResponse("invalid_quote", firstIssueMessage(parsed.error), 400);
    const sub = parsed.data;

    const slug = SlugSchema.safeParse(slugRaw);
    if (!slug.success) return companyNotFound();
    const company = await deps.repo.findActiveCompanyBySlug(slug.data);
    if (!company) return companyNotFound();

    // A retried submission (double tap, flaky network) returns the quote it already created.
    const existing = await deps.repo.findQuoteBySubmissionId(sub.submissionId);
    if (existing) {
      if (existing.companyId !== company.id) return errorResponse("invalid_quote", "This quote request was already used. Please reload the page and try again.", 409);
      const uploaded = new Set((await deps.repo.listPhotoSlots(existing.id)).map((s) => s.roomIndex));
      return Response.json(createdResponse(existing, deps, uploaded), { status: 200 });
    }

    const now = deps.now();
    throwIfBlocked(
      await deps.repo.consumeRateLimits(
        quoteChecks({ namespace: deps.rateLimitNamespace, ipHash: hashIp(deps.env.signingSecret, clientIp(request.headers)), ipPerHour: deps.env.limits.ipQuotesPerHour }),
        now,
      ),
    );

    const product = await deps.repo.findProduct(company.id, sub.productId);
    if (!product || !product.active) {
      return errorResponse("product_unavailable", "That flooring option is no longer available. Please choose another one.", 400);
    }

    const rooms = verifiedRooms(sub, company.id, deps.env.signingSecret);
    // Prices come from the database row, never from the browser.
    const snapshot = productSnapshot(product, now);
    const pricing = priceQuote(rooms, snapshot, company.waste_pct);
    if (!pricing.ok) {
      return errorResponse("room_incomplete", `${pricing.problems[0].message} Please fix it and submit again.`, 400);
    }

    const expectedPhotos = rooms.reduce((n, r) => n + r.photoCount, 0);
    const record: QuoteInsert = {
      company_id: company.id,
      submission_id: sub.submissionId,
      customer_name: sub.customer.name,
      customer_email: sub.customer.email?.toLowerCase() ?? null,
      customer_phone: sub.customer.phone,
      message: sub.message,
      rooms: rooms.map((r, i) => ({
        name: r.name,
        walls: r.walls,
        areaEdits: r.areaEdits,
        photoCount: r.photoCount,
        analysis: r.analysis,
        result: pricing.rooms[i],
      })),
      product: snapshot,
      // Sample-home quotes (demo company) are labelled in the inbox. The marker is inside the signed
      // analysis, so it can't be forged.
      totals: rooms.some((r) => isSampleHomeAnalysis(r.analysis)) ? { ...pricing.totals, sample: true } : pricing.totals,
      expected_photo_count: expectedPhotos,
      photo_consent_at: expectedPhotos > 0 ? now.toISOString() : null,
    };
    const quote = await deps.repo.insertQuote(record);
    return Response.json(createdResponse(quote, deps), { status: 201 });
  } catch (e) {
    return toErrorResponse(e, "api/c/quotes");
  }
}

export async function handleUploadPhotos(request: Request, slugRaw: string, quoteIdRaw: string, deps: ServerDeps): Promise<Response> {
  try {
    const slug = SlugSchema.safeParse(slugRaw);
    if (!slug.success) return companyNotFound();
    const company = await deps.repo.findActiveCompanyBySlug(slug.data);
    if (!company) return companyNotFound();

    const notFound = () => errorResponse("quote_not_found", "We couldn't find this quote request.", 404);
    if (!/^[0-9a-f-]{36}$/i.test(quoteIdRaw)) return notFound();
    const quote = await deps.repo.getQuote(quoteIdRaw);
    if (!quote || quote.companyId !== company.id) return notFound();

    const form = await readForm(request);
    const token = form.get("token");
    const check = typeof token === "string" ? verifyUploadToken(deps.env.signingSecret, token, quote.id, company.id, deps.now().getTime()) : "invalid";
    if (check === "expired") {
      return errorResponse("upload_expired", "The time to add photos to this quote has passed. The company has your quote without these photos.", 410);
    }
    if (check === "invalid") return errorResponse("upload_forbidden", "This photo upload isn't allowed. Please reload the page and try again.", 403);

    const roomIndex = Number(form.get("roomIndex"));
    const expected = Number.isInteger(roomIndex) ? quote.roomPhotoCounts[roomIndex] : undefined;
    if (!expected) return errorResponse("invalid_room", "This room doesn't have photos to upload.", 400);

    const files = form.getAll("images").filter((v): v is File => v instanceof File);
    if (files.length !== expected) {
      return errorResponse("photo_count_mismatch", `Expected ${expected} photo${expected === 1 ? "" : "s"} for this room, got ${files.length}.`, 400);
    }

    const slots = await deps.repo.listPhotoSlots(quote.id);
    const alreadyForRoom = slots.filter((s) => s.roomIndex === roomIndex).length;
    if (alreadyForRoom < expected) {
      // EXIF/GPS stripped, resized and re-encoded exactly like analysis uploads.
      const processed = await preprocessImages(await Promise.all(files.map(async (f) => ({ name: f.name || "photo", bytes: new Uint8Array(await f.arrayBuffer()) }))));
      const rows = [];
      for (const [position, img] of processed.entries()) {
        const path = photoPath(company.id, quote.id, roomIndex, position);
        await deps.repo.storePhoto(path, img.data);
        rows.push({ quote_id: quote.id, company_id: company.id, room_index: roomIndex, position, storage_path: path, bytes: img.data.byteLength });
      }
      await deps.repo.insertQuotePhotos(rows);
    }

    const total = (await deps.repo.listPhotoSlots(quote.id)).length;
    const complete = total >= quote.expectedPhotoCount;
    if (complete && quote.photosStatus !== "complete") await deps.repo.setPhotosStatus(quote.id, "complete");
    return Response.json({ uploaded: expected, photosStatus: complete ? "complete" : quote.photosStatus });
  } catch (e) {
    return toErrorResponse(e, "api/c/quotes/photos");
  }
}
