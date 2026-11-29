import { describe, expect, it } from "vitest";
import { emptyDraft, emptyRoom, type Draft, type DraftRoom } from "@/lib/customer/draft";
import {
  canAnalyze,
  inputsKey,
  isReady,
  knownMeasurementFor,
  quoteRooms,
  resultsReady,
  roomsToAnalyze,
  roomState,
  setAdjust,
  setRoomAnalysis,
  setRoomWalls,
} from "@/lib/customer/flow";
import { sampleAnalysis } from "../helpers/analysis";

const photo = (id: string) => ({ id, name: `${id}.jpg`, lensHint: null });
const withPhotos = (id: string, ...ids: string[]): DraftRoom => ({ ...emptyRoom(id, id), photos: ids.map(photo) });
const analyzed = (r: DraftRoom, usable = true): DraftRoom => setRoomAnalysis(r, JSON.stringify({ ...sampleAnalysis(), usable, issues: usable ? [] : [{ code: "too_dark", message: "Too dark", photoIndex: 1, source: "model" }] }), "sig", inputsKey(r));
const draft = (...rooms: DraftRoom[]): Draft => ({ ...emptyDraft(), rooms });

describe("room readiness", () => {
  it("ready = photos or both walls", () => {
    expect(roomState(emptyRoom("a", "A"))).toBe("empty");
    expect(isReady(emptyRoom("a", "A"))).toBe(false);
    expect(roomState({ ...emptyRoom("a", "A"), walls: { longerFt: 12, shorterFt: null } })).toBe("empty"); // one wall isn't enough alone
    expect(roomState({ ...emptyRoom("a", "A"), walls: { longerFt: 12, shorterFt: 10 } })).toBe("measured");
    expect(roomState(withPhotos("a", "p1"))).toBe("to_analyze");
  });

  it("changing photos or walls after analysis → needs re-analysis", () => {
    const r = analyzed(withPhotos("a", "p1", "p2"));
    expect(roomState(r)).toBe("analyzed");
    expect(roomState({ ...r, photos: [...r.photos, photo("p3")] })).toBe("stale");
    expect(roomState({ ...r, photos: [photo("p1")] })).toBe("stale");
    expect(roomState(setRoomWalls(r, { longerFt: 14, shorterFt: null }))).toBe("stale");
    // Results-screen adjustments are NOT inputs: no re-analysis.
    expect(roomState(setAdjust(r, { longerFt: 13, shorterFt: 10 }, r.adjust.areaEdits))).toBe("analyzed");
  });

  it("unusable photos: not ready until they're changed", () => {
    const r = analyzed(withPhotos("a", "p1"), false);
    expect(roomState(r)).toBe("unusable");
    expect(isReady(r)).toBe(false);
    expect(roomState({ ...r, photos: [photo("p9")] })).toBe("stale");
  });

  it("Analyze is enabled only when every room is ready and something needs measuring", () => {
    expect(canAnalyze(draft())).toBe(false);
    expect(canAnalyze(draft(withPhotos("a", "p1"), emptyRoom("b", "B")))).toBe(false);
    expect(canAnalyze(draft(withPhotos("a", "p1"), { ...emptyRoom("b", "B"), walls: { longerFt: 10, shorterFt: 9 } }))).toBe(true);
    const done = draft(analyzed(withPhotos("a", "p1")), { ...emptyRoom("b", "B"), walls: { longerFt: 10, shorterFt: 9 } });
    expect(canAnalyze(done)).toBe(false);
    expect(resultsReady(done)).toBe(true);
  });

  it("partial failure: rooms that succeeded keep their analysis; only the rest is retried", () => {
    const d = draft(analyzed(withPhotos("a", "p1")), withPhotos("b", "p2"), { ...emptyRoom("c", "C"), walls: { longerFt: 10, shorterFt: 9 } });
    expect(roomsToAnalyze(d).map((r) => r.id)).toEqual(["b"]);
    expect(resultsReady(d)).toBe(false);
  });

  it("one wall is sent to the AI as a ruler; none or both → no ruler", () => {
    expect(knownMeasurementFor({ longerFt: 14, shorterFt: null })).toEqual({ valueFt: 14, which: "longest" });
    expect(knownMeasurementFor({ longerFt: null, shorterFt: 9 })).toEqual({ valueFt: 9, which: "shortest" });
    expect(knownMeasurementFor({ longerFt: null, shorterFt: null })).toBeUndefined();
    expect(knownMeasurementFor({ longerFt: 14, shorterFt: 9 })).toBeUndefined();
  });
});

describe("what gets submitted", () => {
  it("adjusted walls win; analyses only when fresh and usable; never any price", () => {
    const a = setAdjust(analyzed(withPhotos("a", "p1")), { longerFt: 13, shorterFt: null }, { ai: { "section:0": { removed: true } }, manualClosets: [] });
    const stale = { ...analyzed(withPhotos("b", "p2")), photos: [photo("p2"), photo("p3")] };
    const [ra, rb] = quoteRooms(draft(a, stale));
    expect(ra).toMatchObject({ name: "a", walls: { longerFt: 13, shorterFt: null }, photoCount: 1, areaEdits: { ai: { "section:0": { removed: true } } } });
    expect(ra.analysis).toEqual({ json: a.analysis!.json, signature: "sig" });
    expect(rb.analysis).toBeNull();
    expect(Object.keys(ra).sort()).toEqual(["analysis", "areaEdits", "name", "photoCount", "walls"]); // no prices or totals
  });

  it("a new analysis drops edits to the old one's closets but keeps manual closets", () => {
    let r = withPhotos("a", "p1");
    r = setAdjust(r, null, { ai: { "section:1": { removed: true } }, manualClosets: [{ id: "m", label: "Linen", widthFt: 2, depthFt: 2 }] });
    r = analyzed(r);
    expect(r.adjust.areaEdits).toEqual({ ai: {}, manualClosets: [{ id: "m", label: "Linen", widthFt: 2, depthFt: 2 }] });
  });
});
