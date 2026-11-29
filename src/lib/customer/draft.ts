// The customer's draft for one company, kept in THIS browser (localStorage). Only a submitted quote
// reaches the server. Versioned, safe parsing: corrupt or unknown data never crashes the page; the
// unreadable text is backed up under another key and the customer starts fresh with a plain message.
// Photos are NOT here (too big): they live in IndexedDB (photo-store.ts), referenced by id.
import * as z from "zod/v4";
import { NO_AREA_EDITS, type AreaEdits, type Walls } from "@/lib/estimate/merge";
import type { QuoteSummary } from "@/lib/server/handlers/quotes";
import type { LensHint } from "@/lib/images/exif-lite";
import type { UnitSystem } from "@/types";

export const DRAFT_VERSION = 1;
export const draftKey = (slug: string) => `flooring-quote:${slug}`;
export const backupKey = (slug: string, at: number) => `${draftKey(slug)}:backup:${at}`;

export interface DraftPhoto {
  id: string;
  name: string;
  /** Lens info read before resizing (resizing drops EXIF). */
  lensHint: LensHint | null;
}

export interface DraftAnalysis {
  /** Exactly as the server returned it (the signature covers this text). */
  json: string;
  signature: string;
  /** The room's photos + walls when it was analyzed; a change means it needs re-analysis. */
  inputsKey: string;
}

export interface DraftRoom {
  id: string;
  name: string;
  /** Walls entered on the room screen (sent to the AI as a ruler). */
  walls: Walls;
  photos: DraftPhoto[];
  analysis: DraftAnalysis | null;
  /** Changes made on the results screen ("Adjust"): exact, measured, no AI call. */
  adjust: { walls: Walls | null; areaEdits: AreaEdits };
}

export interface Confirmation {
  quoteId: string;
  summary: QuoteSummary;
  /** The likely total shown before submitting, to tell the customer if the saved price differs. */
  shownTotal: number | null;
  photosNotUploaded: number;
}

export interface Draft {
  schemaVersion: typeof DRAFT_VERSION;
  units: UnitSystem;
  rooms: DraftRoom[];
  productId: string | null;
  /** Created once when the request form opens; reused on retries so a double tap can't make two quotes. */
  submissionId: string | null;
  confirmation: Confirmation | null;
}

export const emptyDraft = (): Draft => ({ schemaVersion: DRAFT_VERSION, units: "imperial", rooms: [], productId: null, submissionId: null, confirmation: null });

export const emptyRoom = (id: string, name: string): DraftRoom => ({
  id,
  name,
  walls: { longerFt: null, shorterFt: null },
  photos: [],
  analysis: null,
  adjust: { walls: null, areaEdits: NO_AREA_EDITS },
});

// ---- schemas (structural; values are re-validated by the server on submit) -------------------

const feet = z.number().positive().max(500).nullable();
const WallsSchema = z.object({ longerFt: feet, shorterFt: feet });
const size = { widthFt: z.number().positive().max(100), depthFt: z.number().positive().max(100) };
const AreaEditsSchema = z.object({
  ai: z.record(z.string(), z.union([z.object(size), z.object({ removed: z.literal(true) })])),
  manualClosets: z.array(z.object({ id: z.string(), label: z.string(), ...size })),
});
const RoomSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  walls: WallsSchema,
  photos: z
    .array(z.object({ id: z.string().min(1).max(64), name: z.string().max(200), lensHint: z.object({ focalLength35mm: z.number().nullable(), lensModel: z.string().nullable() }).nullable() }))
    .max(6),
  analysis: z.object({ json: z.string().min(2), signature: z.string().min(1), inputsKey: z.string() }).nullable(),
  adjust: z.object({ walls: WallsSchema.nullable(), areaEdits: AreaEditsSchema }),
});
const range = z.object({ low: z.number(), likely: z.number(), high: z.number() });
const ConfirmationSchema = z.object({
  quoteId: z.string(),
  summary: z.object({ roomCount: z.number(), areaSqft: range.nullable(), totalCost: range.nullable(), productName: z.string().nullable(), isSample: z.boolean() }),
  shownTotal: z.number().nullable(),
  photosNotUploaded: z.number().int().min(0),
});
const DraftShape = z.object({
  schemaVersion: z.literal(DRAFT_VERSION),
  units: z.enum(["imperial", "metric"]),
  rooms: z.array(z.unknown()),
  productId: z.string().nullable(),
  submissionId: z.uuid().nullable(),
  confirmation: z.unknown().nullable(),
});

export type DraftProblem = "corrupt" | "newer_version" | "some_rooms_skipped" | null;

/** Never throws. Unreadable rooms are skipped; anything unrecoverable → an empty draft. */
export function parseDraft(text: string | null): { draft: Draft; problem: DraftProblem } {
  if (text === null) return { draft: emptyDraft(), problem: null };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { draft: emptyDraft(), problem: "corrupt" };
  }
  const version = (raw as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version === "number" && version > DRAFT_VERSION) return { draft: emptyDraft(), problem: "newer_version" };
  const shape = DraftShape.safeParse(raw);
  if (!shape.success) return { draft: emptyDraft(), problem: "corrupt" };
  const rooms: DraftRoom[] = [];
  let skipped = false;
  for (const r of shape.data.rooms) {
    const parsed = RoomSchema.safeParse(r);
    if (parsed.success) rooms.push(parsed.data);
    else skipped = true;
  }
  const confirmation = ConfirmationSchema.safeParse(shape.data.confirmation);
  return {
    draft: { ...shape.data, rooms, confirmation: confirmation.success ? confirmation.data : null },
    problem: skipped ? "some_rooms_skipped" : null,
  };
}

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const PROBLEM_MESSAGES: Record<Exclude<DraftProblem, null>, string> = {
  corrupt: "We couldn't read your saved rooms, so we started a new estimate.",
  newer_version: "Your saved rooms were made with a newer version of this page, so we started a new estimate.",
  some_rooms_skipped: "Some of your saved rooms couldn't be read and were removed.",
};

export function loadDraft(storage: StorageLike | null, slug: string, now = Date.now()): { draft: Draft; problem: DraftProblem } {
  if (!storage) return { draft: emptyDraft(), problem: null };
  let text: string | null = null;
  try {
    text = storage.getItem(draftKey(slug));
  } catch {
    return { draft: emptyDraft(), problem: null };
  }
  const result = parseDraft(text);
  if (result.problem && text !== null) {
    try {
      storage.setItem(backupKey(slug, now), text); // keep the original before it's overwritten
    } catch {
      /* best effort */
    }
  }
  return result;
}

export type SaveResult = "ok" | "full" | "unavailable";

export function saveDraft(storage: StorageLike | null, slug: string, draft: Draft): SaveResult {
  if (!storage) return "unavailable";
  try {
    storage.setItem(draftKey(slug), JSON.stringify(draft));
    return "ok";
  } catch (e) {
    return e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22) ? "full" : "unavailable";
  }
}

export const SAVE_MESSAGES: Record<Exclude<SaveResult, "ok">, string> = {
  full: "Your browser's storage is full, so your rooms may not be kept if you leave this page. Free up space or finish your request now.",
  unavailable: "This browser isn't saving your rooms (private mode?). Finish your request before leaving this page.",
};
