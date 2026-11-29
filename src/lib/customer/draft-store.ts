// External store over the draft in localStorage (useSyncExternalStore): the server snapshot is null,
// so the page renders a loading state on the server and reads the draft only in the browser.
import { emptyDraft, loadDraft, PROBLEM_MESSAGES, SAVE_MESSAGES, saveDraft, type Draft, type StorageLike } from "./draft";

export interface DraftSnapshot {
  draft: Draft;
  /** A plain message about loading/saving problems, or null. */
  notice: string | null;
}

export interface DraftStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): DraftSnapshot;
  getServerSnapshot(): DraftSnapshot | null;
  update(f: (d: Draft) => Draft): Draft;
  dismissNotice(): void;
}

const safeLocalStorage = (): StorageLike | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

export function createDraftStore(slug: string, storage: () => StorageLike | null = safeLocalStorage): DraftStore {
  let current: DraftSnapshot | null = null;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const snapshot = (): DraftSnapshot => {
    if (!current) {
      const r = loadDraft(storage(), slug);
      current = { draft: r.draft, notice: r.problem ? PROBLEM_MESSAGES[r.problem] : null };
    }
    return current;
  };
  return {
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getSnapshot: snapshot,
    getServerSnapshot: () => null,
    update(f) {
      const next = f(snapshot().draft);
      const saved = saveDraft(storage(), slug, next);
      current = { draft: next, notice: saved === "ok" ? snapshot().notice : SAVE_MESSAGES[saved] };
      emit();
      return next;
    },
    dismissNotice() {
      current = { ...snapshot(), notice: null };
      emit();
    },
  };
}

const stores = new Map<string, DraftStore>();
export function draftStoreFor(slug: string): DraftStore {
  let s = stores.get(slug);
  if (!s) stores.set(slug, (s = createDraftStore(slug)));
  return s;
}

export { emptyDraft };
