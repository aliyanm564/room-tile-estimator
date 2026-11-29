// The customer's resized photos, kept in IndexedDB per company draft so a reload or app switch
// doesn't lose them (they're too big for localStorage). Cleared after a successful submit or
// "Start over". Keys: "<slug>/<photoId>".
export interface PhotoStore {
  put(key: string, blob: Blob): Promise<void>;
  get(key: string): Promise<Blob | null>;
  delete(keys: string[]): Promise<void>;
  /** Removes every photo whose key starts with `prefix`. */
  clear(prefix: string): Promise<void>;
}

export class PhotoStoreError extends Error {
  constructor(
    readonly kind: "full" | "unavailable",
    message: string,
  ) {
    super(message);
  }
}

export const photoKey = (slug: string, photoId: string) => `${slug}/${photoId}`;
export const PHOTO_STORE_MESSAGES = {
  full: "Your phone's storage for this site is full, so this photo can't be kept. Free up space, or remove a photo and try again.",
  unavailable: "This browser can't keep photos (private mode?). They'll be lost if you leave this page.",
} as const;

const DB_NAME = "flooring-quote";
const STORE = "photos";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const isQuota = (e: unknown) => e instanceof DOMException && (e.name === "QuotaExceededError" || e.code === 22);

/** IndexedDB implementation. `factory` is injectable for tests (fake-indexeddb); null = not available. */
export function createIdbPhotoStore(factoryArg?: IDBFactory | null): PhotoStore {
  const factory = factoryArg === undefined ? (typeof indexedDB === "undefined" ? null : indexedDB) : factoryArg;
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () => {
    if (!factory) return Promise.reject(new PhotoStoreError("unavailable", PHOTO_STORE_MESSAGES.unavailable));
    dbp ??= new Promise((resolve, reject) => {
      const r = factory.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(new PhotoStoreError("unavailable", PHOTO_STORE_MESSAGES.unavailable));
    });
    return dbp;
  };
  return {
    async put(key, blob) {
      const db = await open();
      // Read the bytes BEFORE opening the transaction: an IndexedDB transaction auto-commits at the
      // first await with no pending request, so awaiting inside it makes the put fail.
      const bytes = await blob.arrayBuffer();
      try {
        // Stored as bytes + type: some browsers can't store Blobs in IndexedDB reliably.
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put({ type: blob.type, bytes }, key);
        await done(tx);
      } catch (e) {
        throw isQuota(e) ? new PhotoStoreError("full", PHOTO_STORE_MESSAGES.full) : new PhotoStoreError("unavailable", PHOTO_STORE_MESSAGES.unavailable);
      }
    },
    async get(key) {
      const db = await open();
      const v = (await req(db.transaction(STORE).objectStore(STORE).get(key))) as { type: string; bytes: ArrayBuffer } | undefined;
      return v ? new Blob([v.bytes], { type: v.type }) : null;
    },
    async delete(keys) {
      if (!keys.length) return;
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      for (const k of keys) tx.objectStore(STORE).delete(k);
      await done(tx);
    },
    async clear(prefix) {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      // All keys starting with prefix: [prefix, prefix + "￿").
      tx.objectStore(STORE).delete(IDBKeyRange.bound(prefix, `${prefix}￿`));
      await done(tx);
    },
  };
}

/** In-memory store (tests, and a fallback when IndexedDB isn't available). */
export function createMemoryPhotoStore(): PhotoStore & { size(): number } {
  const m = new Map<string, Blob>();
  return {
    async put(k, b) {
      m.set(k, b);
    },
    async get(k) {
      return m.get(k) ?? null;
    },
    async delete(keys) {
      for (const k of keys) m.delete(k);
    },
    async clear(prefix) {
      for (const k of [...m.keys()]) if (k.startsWith(prefix)) m.delete(k);
    },
    size: () => m.size,
  };
}
