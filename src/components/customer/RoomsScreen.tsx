"use client";

import { useState } from "react";
import type { Draft, DraftRoom } from "@/lib/customer/draft";
import { canAnalyze, parsedAnalysis, resultsReady, roomState, type RoomState } from "@/lib/customer/flow";
import { ConfirmDelete, Notice, PrimaryButton, SecondaryButton } from "../common/ui";
import type { AnalyzeProgress } from "./CustomerApp";
import { navigate } from "./route";
import Sheet from "./Sheet";

const NAMES = ["Living room", "Bedroom", "Kitchen", "Dining room", "Hallway", "Office", "Basement"];

const STATE_TEXT: Record<RoomState, string> = {
  empty: "Add photos or both walls",
  measured: "Measured",
  to_analyze: "Ready",
  stale: "Changed: measure again",
  analyzed: "Measured from photos",
  unusable: "Photos couldn't be used",
};

function statusLine(room: DraftRoom): string {
  const s = roomState(room);
  const photos = room.photos.length ? `${room.photos.length} photo${room.photos.length === 1 ? "" : "s"} · ` : "";
  return `${photos}${STATE_TEXT[s]}`;
}

export default function RoomsScreen({
  draft,
  isDemo,
  progress,
  roomErrors,
  stopMessage,
  onAddRoom,
  onAnalyze,
  onSampleHome,
  onStartOver,
}: {
  draft: Draft;
  isDemo: boolean;
  progress: AnalyzeProgress | null;
  roomErrors: Record<string, string>;
  stopMessage: string | null;
  onAddRoom: (name: string) => void;
  onAnalyze: () => void;
  onSampleHome: () => void;
  onStartOver: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [other, setOther] = useState("");
  const [otherOpen, setOtherOpen] = useState(false);
  const busy = progress !== null;
  const ready = resultsReady(draft);
  const analyzable = canAnalyze(draft);

  const pick = (name: string) => {
    setAdding(false);
    setOtherOpen(false);
    setOther("");
    const taken = draft.rooms.filter((r) => r.name === name || r.name.startsWith(`${name} `)).length;
    onAddRoom(taken ? `${name} ${taken + 1}` : name);
  };

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">Your rooms</h1>

      {draft.rooms.length === 0 ? (
        <p className="text-base text-stone-600">Add each room you want flooring for.</p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Rooms">
          {draft.rooms.map((room) => {
            const state = roomState(room);
            const issues = state === "unusable" ? (parsedAnalysis(room)?.issues ?? []) : [];
            return (
              <li key={room.id}>
                <a href={`#/room/${encodeURIComponent(room.id)}`} data-testid="room-row" className="flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 ring-1 ring-stone-200 active:bg-stone-50">
                  <span className="min-w-0">
                    <span className="block break-words text-base font-semibold">{room.name}</span>
                    <span className={`block text-sm ${state === "empty" || state === "unusable" || state === "stale" ? "text-amber-800" : "text-stone-600"}`}>{statusLine(room)}</span>
                  </span>
                  <span aria-hidden className="text-xl text-stone-400">
                    ›
                  </span>
                </a>
                {issues.length > 0 && (
                  <div className="mt-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-amber-200" data-testid="what-to-fix">
                    <p className="font-semibold">What to fix</p>
                    <ul className="mt-1 list-disc pl-5">
                      {issues.map((i, k) => (
                        <li key={k}>{i.message}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {roomErrors[room.id] && (
                  <p className="mt-1 text-sm text-red-800" role="alert">
                    {roomErrors[room.id]}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <SecondaryButton onClick={() => setAdding(true)} disabled={busy}>
        + Add room
      </SecondaryButton>

      {stopMessage && <Notice tone="error">{stopMessage}</Notice>}
      {progress && (
        <p role="status" aria-live="polite" className="text-center text-base font-semibold" data-testid="analyze-progress">
          Measuring room {progress.index} of {progress.total}…
        </p>
      )}

      {ready && !analyzable ? (
        <PrimaryButton onClick={() => navigate({ name: "results" })}>See prices</PrimaryButton>
      ) : (
        draft.rooms.length > 0 && (
          <PrimaryButton onClick={onAnalyze} disabled={!analyzable || busy}>
            {busy ? "Measuring…" : "Analyze"}
          </PrimaryButton>
        )
      )}
      {draft.rooms.length > 0 && !analyzable && !ready && !busy && (
        <p className="text-center text-sm text-stone-600">Each room needs photos or both walls.</p>
      )}

      {isDemo && draft.rooms.length === 0 && (
        <button type="button" onClick={onSampleHome} className="min-h-11 text-sm font-semibold text-sky-800 underline underline-offset-4">
          Try with a sample home
        </button>
      )}

      {draft.rooms.length > 0 && !busy && (
        <div className="mt-4 flex justify-center">
          <ConfirmDelete label="Start over" confirmLabel="Yes, start over" message="Remove all rooms and photos and start a new estimate?" onConfirm={onStartOver} />
        </div>
      )}

      {adding && (
        <Sheet title="Add a room" onClose={() => setAdding(false)}>
          <div className="flex flex-wrap gap-2">
            {NAMES.map((n) => (
              <button key={n} type="button" onClick={() => pick(n)} className="min-h-11 rounded-full bg-stone-100 px-4 text-base font-semibold active:bg-stone-200">
                {n}
              </button>
            ))}
            <button type="button" onClick={() => setOtherOpen(true)} className="min-h-11 rounded-full bg-stone-100 px-4 text-base font-semibold active:bg-stone-200">
              Other
            </button>
          </div>
          {otherOpen && (
            <form
              className="mt-4 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (other.trim()) pick(other.trim().slice(0, 80));
              }}
            >
              <input
                autoFocus
                aria-label="Room name"
                value={other}
                maxLength={80}
                onChange={(e) => setOther(e.target.value)}
                placeholder="e.g. Sunroom"
                className="min-h-12 min-w-0 flex-1 rounded-xl px-3 text-lg ring-1 ring-stone-300"
              />
              <PrimaryButton type="submit" disabled={!other.trim()}>
                Add
              </PrimaryButton>
            </form>
          )}
        </Sheet>
      )}
    </div>
  );
}
