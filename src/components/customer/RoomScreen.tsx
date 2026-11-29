"use client";

import { useRef, useState } from "react";
import type { DraftRoom } from "@/lib/customer/draft";
import { MAX_PHOTOS, parsedAnalysis, roomState } from "@/lib/customer/flow";
import type { Walls } from "@/lib/estimate/merge";
import type { UnitSystem } from "@/types";
import UnitsToggle from "../UnitsToggle";
import { ConfirmDelete, EditableName, Notice, PrimaryButton } from "../common/ui";
import { navigate } from "./route";
import TipsSheet from "./TipsSheet";
import WallFields from "./WallFields";

export default function RoomScreen({
  room,
  units,
  thumbs,
  photoNotice,
  onUnits,
  onRename,
  onWalls,
  onAddPhotos,
  onRemovePhoto,
  onDelete,
}: {
  room: DraftRoom;
  units: UnitSystem;
  thumbs: Record<string, string>;
  photoNotice: string | null;
  onUnits: (u: UnitSystem) => void;
  onRename: (name: string) => void;
  onWalls: (w: Walls) => void;
  onAddPhotos: (files: File[]) => Promise<void>;
  onRemovePhoto: (id: string) => void;
  onDelete: () => void;
}) {
  const [tips, setTips] = useState(false);
  const [adding, setAdding] = useState(false);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const input = useRef<HTMLInputElement>(null);
  const full = room.photos.length >= MAX_PHOTOS;
  const issues = roomState(room) === "unusable" ? (parsedAnalysis(room)?.issues ?? []) : [];

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setAdding(true);
    await onAddPhotos([...files]);
    setAdding(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <a href="#/" className="-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-base font-medium text-stone-700">
          ← Your rooms
        </a>
        <button type="button" onClick={() => setTips(true)} className="min-h-11 rounded-full px-4 text-sm font-semibold ring-1 ring-stone-300">
          Tips
        </button>
      </div>
      <EditableName value={room.name} label="Room name" onSave={(v) => v.trim() && onRename(v.trim().slice(0, 80))} />

      {issues.length > 0 && (
        <Notice tone="warn">
          <p className="font-semibold">These photos couldn&apos;t be measured. What to fix:</p>
          <ul className="mt-1 list-disc pl-5">
            {issues.map((i, k) => (
              <li key={k}>{i.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      <section aria-labelledby="photos-h" className="flex flex-col gap-3">
        <h2 id="photos-h" className="text-lg font-bold">
          Add photos <span className="font-normal text-stone-600">(1–{MAX_PHOTOS})</span>
        </h2>
        {room.photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-2" aria-label="Photos">
            {room.photos.map((p, i) => (
              <li key={p.id} className="relative">
                {thumbs[p.id] && !broken[p.id] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- local object URL
                  <img src={thumbs[p.id]} alt={`Photo ${i + 1}`} onError={() => setBroken((b) => ({ ...b, [p.id]: true }))} className="aspect-square w-full rounded-xl object-cover ring-1 ring-stone-200" data-testid="room-photo" />
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center break-all rounded-xl bg-stone-100 p-1 text-center text-xs text-stone-600 ring-1 ring-stone-200" data-testid="room-photo">
                    {p.name}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onRemovePhoto(p.id)}
                  aria-label={`Remove photo ${i + 1}`}
                  className="absolute -right-1 -top-1 flex h-11 w-11 items-center justify-center"
                >
                  <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-base text-white">
                    ×
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!full && (
          <label className={`inline-flex min-h-12 cursor-pointer items-center justify-center rounded-xl px-4 text-base font-semibold ${room.photos.length ? "bg-white ring-1 ring-stone-300" : "bg-[var(--brand)] text-[var(--brand-text)]"}`}>
            {adding ? "Adding…" : room.photos.length ? "Add more photos" : "Take or choose photos"}
            <input ref={input} type="file" accept="image/*" multiple className="sr-only" disabled={adding} onChange={(e) => pick(e.target.files)} data-testid="photo-input" />
          </label>
        )}
        {photoNotice && <p className="text-sm text-amber-800">{photoNotice}</p>}
      </section>

      <section aria-labelledby="walls-h" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="walls-h" className="text-lg font-bold">
            Walls
          </h2>
          <UnitsToggle value={units} onChange={onUnits} />
        </div>
        <p className="text-sm text-stone-600">Optional: one measurement makes your estimate more accurate.</p>
        <WallFields key={units} walls={room.walls} units={units} onChange={onWalls} />
      </section>

      <PrimaryButton onClick={() => navigate({ name: "rooms" })}>Done</PrimaryButton>
      <div className="flex justify-center">
        <ConfirmDelete label="Delete room" message={`Delete "${room.name}" and its photos?`} onConfirm={onDelete} />
      </div>
      {tips && <TipsSheet onClose={() => setTips(false)} />}
    </div>
  );
}
