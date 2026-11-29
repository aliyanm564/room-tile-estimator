import { describe, expect, it } from "vitest";
import { backupKey, draftKey, emptyDraft, emptyRoom, loadDraft, parseDraft, saveDraft, type Draft, type StorageLike } from "@/lib/customer/draft";
import { createDraftStore } from "@/lib/customer/draft-store";

function memory(initial: Record<string, string> = {}, { full = false } = {}): StorageLike & { items: Map<string, string> } {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => {
      if (full) throw new DOMException("full", "QuotaExceededError");
      items.set(k, v);
    },
    removeItem: (k) => void items.delete(k),
  };
}

const withRooms = (): Draft => ({ ...emptyDraft(), rooms: [{ ...emptyRoom("r1", "Kitchen"), walls: { longerFt: 12, shorterFt: 10 } }, emptyRoom("r2", "Hall")] });

describe("customer draft storage", () => {
  it("round-trips a draft, one key per company", () => {
    const s = memory();
    expect(saveDraft(s, "acme-floors", withRooms())).toBe("ok");
    expect(s.items.has(draftKey("acme-floors"))).toBe(true);
    expect(loadDraft(s, "acme-floors")).toEqual({ draft: withRooms(), problem: null });
    expect(loadDraft(s, "beta-floors").draft.rooms).toEqual([]); // drafts are per company
  });

  it("corrupt JSON or wrong shape → empty draft + message, and the original text is backed up", () => {
    const s = memory({ [draftKey("acme-floors")]: "{not json" });
    const r = loadDraft(s, "acme-floors", 1234);
    expect(r).toEqual({ draft: emptyDraft(), problem: "corrupt" });
    expect(s.items.get(backupKey("acme-floors", 1234))).toBe("{not json");
    expect(parseDraft(JSON.stringify({ schemaVersion: 1, rooms: "nope" })).problem).toBe("corrupt");
  });

  it("a newer version is never misread", () => {
    expect(parseDraft(JSON.stringify({ ...withRooms(), schemaVersion: 2 }))).toEqual({ draft: emptyDraft(), problem: "newer_version" });
  });

  it("a bad room is skipped; the rest is kept", () => {
    const d = withRooms() as unknown as { rooms: unknown[] };
    d.rooms.push({ id: "bad", name: "", walls: "?" });
    const r = parseDraft(JSON.stringify(d));
    expect(r.problem).toBe("some_rooms_skipped");
    expect(r.draft.rooms.map((x) => x.id)).toEqual(["r1", "r2"]);
  });

  it("storage full or blocked → a plain message, never a crash", () => {
    expect(saveDraft(memory({}, { full: true }), "acme-floors", withRooms())).toBe("full");
    expect(saveDraft(null, "acme-floors", withRooms())).toBe("unavailable");
    const store = createDraftStore("acme-floors", () => memory({}, { full: true }));
    store.update((d) => ({ ...d, units: "metric" }));
    expect(store.getSnapshot().draft.units).toBe("metric"); // still usable in memory
    expect(store.getSnapshot().notice).toMatch(/storage is full/);
  });

  it("the submissionId survives a reload (a retried submit reuses it)", () => {
    const s = memory();
    saveDraft(s, "acme-floors", { ...withRooms(), submissionId: "5e1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d" });
    expect(loadDraft(s, "acme-floors").draft.submissionId).toBe("5e1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d");
  });
});
