// The customer flow's rules (pure): room readiness, what needs (re-)analysis, and what gets priced
// and submitted. The same `quoteRooms()` feeds the on-screen prices AND the submission, so what the
// customer sees and what the server recomputes come from identical inputs.
import type { RoomAnalysis } from "@/lib/ai/schema";
import type { KnownMeasurement } from "@/lib/ai/schema";
import type { AreaEdits, Walls } from "@/lib/estimate/merge";
import type { PricingRoom } from "@/lib/quote/pricing";
import type { QuoteRoomInput } from "@/lib/quote/schema";
import type { Draft, DraftRoom } from "./draft";

export const MAX_PHOTOS = 6;

export const hasBothWalls = (w: Walls) => w.longerFt !== null && w.shorterFt !== null;

/** What an analysis depends on: the photos and the walls entered on the room screen. */
export const inputsKey = (room: Pick<DraftRoom, "photos" | "walls">) =>
  JSON.stringify({ p: room.photos.map((p) => p.id), l: room.walls.longerFt, s: room.walls.shorterFt });

const parsedCache = new Map<string, RoomAnalysis | null>();
export function parsedAnalysis(room: DraftRoom): RoomAnalysis | null {
  if (!room.analysis) return null;
  const json = room.analysis.json;
  if (!parsedCache.has(json)) {
    let a: RoomAnalysis | null = null;
    try {
      a = JSON.parse(json) as RoomAnalysis;
    } catch {
      a = null;
    }
    parsedCache.set(json, a);
  }
  return parsedCache.get(json) ?? null;
}

export type RoomState =
  | "empty" // no photos, not both walls
  | "measured" // both walls: no AI needed
  | "to_analyze" // has photos, not analyzed yet
  | "stale" // photos or walls changed since the analysis
  | "analyzed" // fresh, usable analysis
  | "unusable"; // the AI couldn't measure these photos: retake them

export function roomState(room: DraftRoom): RoomState {
  if (hasBothWalls(room.walls)) return "measured";
  const a = room.analysis;
  if (a && a.inputsKey === inputsKey(room)) return parsedAnalysis(room)?.usable ? "analyzed" : "unusable";
  if (room.photos.length === 0) return "empty";
  return a ? "stale" : "to_analyze";
}

/** A room is ready for "Analyze" when it has photos or both walls (and isn't waiting for new photos). */
export const isReady = (room: DraftRoom) => !["empty", "unusable"].includes(roomState(room));

export const roomsToAnalyze = (d: Draft) => d.rooms.filter((r) => ["to_analyze", "stale"].includes(roomState(r)));

export const canAnalyze = (d: Draft) => d.rooms.length > 0 && d.rooms.every(isReady) && roomsToAnalyze(d).length > 0;

/** Results are available when every room is measured or has a fresh usable analysis. */
export const resultsReady = (d: Draft) => d.rooms.length > 0 && d.rooms.every((r) => ["measured", "analyzed"].includes(roomState(r)));

/** One wall entered → it's sent to the AI as a ruler. */
export function knownMeasurementFor(walls: Walls): KnownMeasurement | undefined {
  if (walls.longerFt !== null && walls.shorterFt === null) return { valueFt: walls.longerFt, which: "longest" };
  if (walls.shorterFt !== null && walls.longerFt === null) return { valueFt: walls.shorterFt, which: "shortest" };
  return undefined;
}

/** Walls used for the estimate: the results-screen adjustments win over what was entered. */
export const effectiveWalls = (room: DraftRoom): Walls => room.adjust.walls ?? room.walls;

/** The analysis to use for a room (usable only), or null. */
function analysisFor(room: DraftRoom): { parsed: RoomAnalysis; signed: { json: string; signature: string } } | null {
  const parsed = parsedAnalysis(room);
  if (!room.analysis || !parsed?.usable) return null;
  const state = roomState(room);
  if (state !== "analyzed" && state !== "measured") return null;
  return { parsed, signed: { json: room.analysis.json, signature: room.analysis.signature } };
}

/** What the server receives for each room (prices are never sent). */
export function quoteRooms(d: Draft): QuoteRoomInput[] {
  return d.rooms.map((room) => ({
    name: room.name,
    walls: effectiveWalls(room),
    analysis: analysisFor(room)?.signed ?? null,
    areaEdits: room.adjust.areaEdits,
    photoCount: room.photos.length,
  }));
}

/** The same rooms, for on-screen pricing with the shared calc code. */
export function pricingRooms(d: Draft): PricingRoom[] {
  return d.rooms.map((room) => ({
    name: room.name,
    walls: effectiveWalls(room),
    analysis: analysisFor(room)?.parsed ?? null,
    areaEdits: room.adjust.areaEdits,
  }));
}

// ---- immutable updates --------------------------------------------------------------------------

export function updateRoom(d: Draft, id: string, f: (r: DraftRoom) => DraftRoom): Draft {
  return { ...d, rooms: d.rooms.map((r) => (r.id === id ? f(r) : r)), confirmation: null };
}

/** Walls changed on the room screen: new inputs, so results-screen wall adjustments are reset. */
export const setRoomWalls = (r: DraftRoom, walls: Walls): DraftRoom => ({ ...r, walls, adjust: { ...r.adjust, walls: null } });

/** A new analysis: edits to the OLD analysis's closets no longer apply; manual closets stay. */
export const setRoomAnalysis = (r: DraftRoom, json: string, signature: string, key: string): DraftRoom => ({
  ...r,
  analysis: { json, signature, inputsKey: key },
  adjust: { ...r.adjust, areaEdits: { ai: {}, manualClosets: r.adjust.areaEdits.manualClosets } },
});

export const setAdjust = (r: DraftRoom, walls: Walls | null, areaEdits: AreaEdits): DraftRoom => ({ ...r, adjust: { walls, areaEdits } });
