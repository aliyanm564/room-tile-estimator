import { IDBFactory } from "fake-indexeddb";
import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { createIdbPhotoStore, createMemoryPhotoStore, photoKey, PhotoStoreError } from "@/lib/customer/photo-store";

const jpeg = (n: number) => new Blob([new Uint8Array(n).fill(7)], { type: "image/jpeg" });

describe.each([
  ["IndexedDB (fake)", () => createIdbPhotoStore(new IDBFactory())],
  ["memory", () => createMemoryPhotoStore()],
])("photo store: %s", (_name, make) => {
  it("keeps photos across 'reloads' and clears them per company", async () => {
    const store = make();
    await store.put(photoKey("acme-floors", "p1"), jpeg(10));
    await store.put(photoKey("acme-floors", "p2"), jpeg(20));
    await store.put(photoKey("beta-floors", "p1"), jpeg(30));
    const got = await store.get(photoKey("acme-floors", "p2"));
    expect(got?.size).toBe(20);
    expect(got?.type).toBe("image/jpeg");

    await store.delete([photoKey("acme-floors", "p1")]);
    expect(await store.get(photoKey("acme-floors", "p1"))).toBeNull();

    await store.clear("acme-floors/");
    expect(await store.get(photoKey("acme-floors", "p2"))).toBeNull();
    expect((await store.get(photoKey("beta-floors", "p1")))?.size).toBe(30); // other company untouched
  });
});

describe("photo store: real-browser transaction rules", () => {
  it("a slow-to-read photo is still saved (bytes are read before the transaction opens)", async () => {
    // Regression: awaiting blob.arrayBuffer() INSIDE the transaction let it auto-commit first, so
    // photos silently weren't kept across reloads in Chrome.
    const store = createIdbPhotoStore(new IDBFactory());
    const real = jpeg(42);
    const slowBlob = {
      type: "image/jpeg",
      size: 42,
      arrayBuffer: () => new Promise<ArrayBuffer>((res) => setTimeout(async () => res(await real.arrayBuffer()), 20)),
    } as unknown as Blob;
    await store.put("acme-floors/slow", slowBlob);
    expect((await store.get("acme-floors/slow"))?.size).toBe(42);
  });
});

describe("photo store errors", () => {
  it("no IndexedDB (e.g. some private modes) → a friendly 'unavailable' error", async () => {
    const store = createIdbPhotoStore(null);
    const err = await store.put("x/y", jpeg(1)).catch((e) => e);
    expect(err).toBeInstanceOf(PhotoStoreError);
    expect(err.kind).toBe("unavailable");
  });

  it("quota exceeded → a friendly 'full' error", async () => {
    const factory = new IDBFactory();
    const store = createIdbPhotoStore(factory);
    await store.put("a/1", jpeg(1)); // open the DB
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException("quota", "QuotaExceededError");
    };
    try {
      const err = await store.put("a/2", jpeg(1)).catch((e) => e);
      expect(err).toBeInstanceOf(PhotoStoreError);
      expect(err.kind).toBe("full");
      expect(err.message).toMatch(/storage for this site is full/);
    } finally {
      IDBObjectStore.prototype.put = original;
    }
  });
});
