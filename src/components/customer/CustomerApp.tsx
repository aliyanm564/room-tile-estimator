"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { emptyDraft, emptyRoom, type Draft } from "@/lib/customer/draft";
import { draftStoreFor } from "@/lib/customer/draft-store";
import { inputsKey, knownMeasurementFor, MAX_PHOTOS, resultsReady, roomsToAnalyze, setRoomAnalysis, setRoomWalls, updateRoom } from "@/lib/customer/flow";
import { createIdbPhotoStore, createMemoryPhotoStore, photoKey, PhotoStoreError, type PhotoStore } from "@/lib/customer/photo-store";
import { EstimateApiError, requestAnalysis, requestJson } from "@/lib/estimate/api-client";
import { newId } from "@/lib/id";
import { shrinkForUpload } from "@/lib/images/shrink-client";
import type { PublicCatalog } from "@/lib/server/handlers/catalog";
import type { SampleHomeResponse } from "@/lib/server/handlers/sample-home";
import { Notice } from "../common/ui";
import DoneScreen from "./DoneScreen";
import RequestScreen from "./RequestScreen";
import ResultsScreen from "./ResultsScreen";
import RoomScreen from "./RoomScreen";
import RoomsScreen from "./RoomsScreen";
import { navigate, useRoute } from "./route";

export interface AnalyzeProgress {
  index: number;
  total: number;
}

/** Errors that affect every room: stop the loop and say why. */
const STOP_CODES = new Set(["rate_limited", "network_error", "client_timeout", "company_not_found", "ai_unavailable", "connection_failed", "missing_api_key", "auth_failed"]);

export default function CustomerApp({ slug, initialCatalog, isDemo }: { slug: string; initialCatalog: PublicCatalog; isDemo: boolean }) {
  const store = draftStoreFor(slug);
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const route = useRoute();
  const [catalog, setCatalog] = useState(initialCatalog);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<AnalyzeProgress | null>(null);
  const [roomErrors, setRoomErrors] = useState<Record<string, string>>({});
  const [stopMessage, setStopMessage] = useState<string | null>(null);
  const busy = useRef(false);
  const photosRef = useRef<PhotoStore | null>(null);
  const thumbsRef = useRef<Record<string, string>>({});
  const [productMessage, setProductMessage] = useState<string | null>(null);

  const photos = useCallback((): PhotoStore => {
    photosRef.current ??= typeof indexedDB === "undefined" ? createMemoryPhotoStore() : createIdbPhotoStore();
    return photosRef.current;
  }, []);

  // Thumbnails for photos kept from an earlier visit (IndexedDB → object URLs).
  const draftPhotoIds = snap?.draft.rooms.flatMap((r) => r.photos.map((p) => p.id)).join(",") ?? "";
  useEffect(() => {
    if (!draftPhotoIds) return;
    let alive = true;
    (async () => {
      const ids = draftPhotoIds.split(",");
      const loaded: Record<string, string> = {};
      for (const id of ids) {
        if (thumbsRef.current[id]) continue;
        try {
          const blob = await photos().get(photoKey(slug, id));
          if (blob) loaded[id] = URL.createObjectURL(blob);
        } catch {
          /* shown as a missing photo */
        }
      }
      if (alive && Object.keys(loaded).length) setThumbs((t) => ({ ...t, ...loaded }));
    })();
    return () => {
      alive = false;
    };
  }, [draftPhotoIds, photos, slug]);
  useEffect(() => {
    thumbsRef.current = thumbs;
  }, [thumbs]);

  const update = useCallback((f: (d: Draft) => Draft) => store.update(f), [store]);

  async function addPhotos(roomId: string, files: File[]) {
    setPhotoNotice(null);
    for (const file of files) {
      const room = store.getSnapshot().draft.rooms.find((r) => r.id === roomId);
      if (!room || room.photos.length >= MAX_PHOTOS) {
        setPhotoNotice(`Up to ${MAX_PHOTOS} photos per room.`);
        break;
      }
      const prepared = await shrinkForUpload(file);
      const id = newId();
      try {
        await photos().put(photoKey(slug, id), prepared.file);
      } catch (e) {
        setPhotoNotice(e instanceof PhotoStoreError ? e.message : "This photo couldn't be added. Try again.");
        if (e instanceof PhotoStoreError && e.kind === "full") break;
        // Not kept across reloads, but still usable now.
      }
      setThumbs((t) => ({ ...t, [id]: URL.createObjectURL(prepared.file) }));
      update((d) => updateRoom(d, roomId, (r) => ({ ...r, photos: [...r.photos, { id, name: prepared.name, lensHint: prepared.lensHint }] })));
    }
  }

  async function removePhoto(roomId: string, photoId: string) {
    update((d) => updateRoom(d, roomId, (r) => ({ ...r, photos: r.photos.filter((p) => p.id !== photoId) })));
    if (thumbs[photoId]) URL.revokeObjectURL(thumbs[photoId]);
    await photos().delete([photoKey(slug, photoId)]).catch(() => {});
  }

  async function deleteRoom(roomId: string) {
    const room = store.getSnapshot().draft.rooms.find((r) => r.id === roomId);
    update((d) => ({ ...d, rooms: d.rooms.filter((r) => r.id !== roomId), confirmation: null }));
    if (room) await photos().delete(room.photos.map((p) => photoKey(slug, p.id))).catch(() => {});
    navigate({ name: "rooms" }, { replace: true });
  }

  async function startOver() {
    store.update(() => emptyDraft());
    for (const url of Object.values(thumbs)) URL.revokeObjectURL(url);
    setThumbs({});
    setRoomErrors({});
    setStopMessage(null);
    await photos().clear(`${slug}/`).catch(() => {});
    navigate({ name: "rooms" }, { replace: true });
  }

  /** Analyzes the rooms that need it, one at a time. Rooms that succeed keep their result. */
  async function analyze() {
    if (busy.current) return; // double taps
    busy.current = true;
    setStopMessage(null);
    const todo = roomsToAnalyze(store.getSnapshot().draft);
    try {
      for (const [i, room] of todo.entries()) {
        setProgress({ index: i + 1, total: todo.length });
        setRoomErrors((e) => ({ ...e, [room.id]: "" }));
        const key = inputsKey(room);
        try {
          const prepared = [];
          for (const p of room.photos) {
            const blob = await photos().get(photoKey(slug, p.id)).catch(() => null);
            if (!blob) throw new EstimateApiError("photo_missing", "A photo of this room couldn't be found. Remove it and add it again.");
            prepared.push({ file: blob, name: p.name, lensHint: p.lensHint, shrunk: true });
          }
          const res = await requestAnalysis(slug, prepared, knownMeasurementFor(room.walls), { roomName: room.name });
          // Ignore the result if the room changed while it was being measured.
          update((d) => updateRoom(d, room.id, (r) => (inputsKey(r) === key ? setRoomAnalysis(r, res.analysisToken.json, res.analysisToken.signature, key) : r)));
        } catch (e) {
          const message = e instanceof EstimateApiError ? e.message : "Something went wrong measuring this room. Please try again.";
          if (e instanceof EstimateApiError && STOP_CODES.has(e.code)) {
            setStopMessage(message);
            break;
          }
          setRoomErrors((errs) => ({ ...errs, [room.id]: message }));
        }
      }
    } finally {
      busy.current = false;
      setProgress(null);
    }
    if (resultsReady(store.getSnapshot().draft)) navigate({ name: "results" });
  }

  async function loadSampleHome() {
    if (busy.current) return;
    busy.current = true;
    setStopMessage(null);
    try {
      const res = await requestJson<SampleHomeResponse>(`/api/c/${encodeURIComponent(slug)}/sample-home`);
      update((d) => ({
        ...d,
        confirmation: null,
        rooms: res.rooms.map((sr) => {
          const room = { ...emptyRoom(newId(), sr.name), walls: sr.walls };
          return sr.analysisToken ? setRoomAnalysis(room, sr.analysisToken.json, sr.analysisToken.signature, inputsKey(room)) : room;
        }),
      }));
      navigate({ name: "results" });
    } catch (e) {
      setStopMessage(e instanceof EstimateApiError ? e.message : "The sample home couldn't be loaded. Please try again.");
    } finally {
      busy.current = false;
    }
  }

  async function clearPhotosAfterSubmit() {
    for (const url of Object.values(thumbs)) URL.revokeObjectURL(url);
    setThumbs({});
    await photos().clear(`${slug}/`).catch(() => {});
  }

  const refreshCatalog = useCallback(async () => {
    try {
      setCatalog(await requestJson<PublicCatalog>(`/api/c/${encodeURIComponent(slug)}/catalog`));
    } catch {
      /* keep what we have; the server re-checks everything on submit */
    }
  }, [slug]);

  if (!snap) return <p className="py-10 text-center text-stone-600">Loading…</p>;
  const draft = snap.draft;
  const company = catalog.company;

  const notices = (
    <>
      {snap.notice && (
        <Notice tone="warn" onDismiss={store.dismissNotice}>
          {snap.notice}
        </Notice>
      )}
    </>
  );

  if (draft.confirmation && route.name !== "done") {
    // After a submit, the confirmation stays until the customer starts a new estimate.
    return <DoneScreen company={company} confirmation={draft.confirmation} onStartNew={() => startOver()} />;
  }

  switch (route.name) {
    case "room": {
      const room = draft.rooms.find((r) => r.id === route.id);
      if (!room) return <RoomsRedirect />;
      return (
        <>
          {notices}
          <RoomScreen
            room={room}
            units={draft.units}
            thumbs={thumbs}
            photoNotice={photoNotice}
            onUnits={(u) => update((d) => ({ ...d, units: u }))}
            onRename={(name) => update((d) => updateRoom(d, room.id, (r) => ({ ...r, name })))}
            onWalls={(w) => update((d) => updateRoom(d, room.id, (r) => setRoomWalls(r, w)))}
            onAddPhotos={(files) => addPhotos(room.id, files)}
            onRemovePhoto={(id) => removePhoto(room.id, id)}
            onDelete={() => deleteRoom(room.id)}
          />
        </>
      );
    }
    case "results":
      return (
        <>
          {notices}
          <ResultsScreen draft={draft} catalog={catalog} update={update} refreshCatalog={refreshCatalog} productMessage={productMessage} />
        </>
      );
    case "request":
      return (
        <>
          {notices}
          <RequestScreen
            slug={slug}
            draft={draft}
            catalog={catalog}
            update={update}
            photos={photos}
            refreshCatalog={refreshCatalog}
            onDone={() => clearPhotosAfterSubmit()}
            onProductUnavailable={setProductMessage}
          />
        </>
      );
    case "done":
      return draft.confirmation ? <DoneScreen company={company} confirmation={draft.confirmation} onStartNew={() => startOver()} /> : <RoomsRedirect />;
    default:
      return (
        <>
          {notices}
          <RoomsScreen
            draft={draft}
            isDemo={isDemo}
            progress={progress}
            roomErrors={roomErrors}
            stopMessage={stopMessage}
            onAddRoom={(name) => {
              const id = newId();
              update((d) => ({ ...d, rooms: [...d.rooms, emptyRoom(id, name)], confirmation: null }));
              navigate({ name: "room", id });
            }}
            onAnalyze={analyze}
            onSampleHome={loadSampleHome}
            onStartOver={startOver}
          />
        </>
      );
  }
}

function RoomsRedirect() {
  useEffect(() => navigate({ name: "rooms" }, { replace: true }), []);
  return null;
}
