"use client";

import { useEffect, useRef, useState } from "react";
import { assetPath, prepareAsset, type AssetKind } from "@/lib/dashboard/images";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { PUBLIC_ASSETS_BUCKET } from "@/lib/storage-buckets";

/** What the image should become on save: unchanged, removed, or a new resized image. */
export type ImageChange = { kind: "keep" } | { kind: "remove" } | { kind: "new"; blob: Blob; ext: "jpg" | "webp"; previewUrl: string };

/** Uploads a new image with the user's own session (RLS: own company folder only). Returns its path. */
export async function uploadAsset(companyId: string, kind: AssetKind, change: Extract<ImageChange, { kind: "new" }>): Promise<string> {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
  const path = assetPath(companyId, kind, change.ext, random);
  const { error } = await getBrowserSupabase()
    .storage.from(PUBLIC_ASSETS_BUCKET)
    .upload(path, change.blob, { contentType: change.ext === "webp" ? "image/webp" : "image/jpeg", cacheControl: "31536000", upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

/** `imageChangeArg(change, path)`: what to send to the server action (undefined = keep). */
export const imageChangeArg = (change: ImageChange, uploadedPath: string | null): string | null | undefined =>
  change.kind === "keep" ? undefined : change.kind === "remove" ? null : uploadedPath;

export default function ImageField({
  label,
  kind,
  currentUrl,
  change,
  onChange,
  disabled,
}: {
  label: string;
  kind: AssetKind;
  currentUrl: string | null;
  change: ImageChange;
  onChange: (c: ImageChange) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => void (change.kind === "new" && URL.revokeObjectURL(change.previewUrl)), [change]);

  const shown = change.kind === "new" ? change.previewUrl : change.kind === "remove" ? null : currentUrl;

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const r = await prepareAsset(file, kind);
    setBusy(false);
    if (input.current) input.current.value = "";
    if ("error" in r) return setError(r.error);
    onChange({ kind: "new", blob: r.blob, ext: r.ext, previewUrl: URL.createObjectURL(r.blob) });
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-base font-semibold">
        {label} <span className="font-normal text-stone-600">(optional)</span>
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <div className={`flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-stone-100 ring-1 ring-stone-200 ${kind === "logo" ? "p-2" : ""}`}>
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element -- user-uploaded image from storage / a local preview
            <img src={shown} alt="" className={kind === "logo" ? "max-h-full max-w-full object-contain" : "h-full w-full object-cover"} />
          ) : (
            <span className="text-xs text-stone-500">No image</span>
          )}
        </div>
        {!disabled && (
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-11 cursor-pointer items-center rounded-xl bg-white px-4 text-sm font-semibold ring-1 ring-stone-300 active:bg-stone-100">
              {busy ? "Preparing…" : shown ? "Replace image" : "Choose image"}
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {shown && (
              <button type="button" onClick={() => onChange(currentUrl && change.kind === "new" ? { kind: "keep" } : { kind: "remove" })} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-red-800">
                {change.kind === "new" && currentUrl ? "Undo" : "Remove image"}
              </button>
            )}
            {change.kind === "remove" && currentUrl && (
              <button type="button" onClick={() => onChange({ kind: "keep" })} className="min-h-11 rounded-xl px-3 text-sm font-semibold text-sky-800">
                Undo
              </button>
            )}
          </div>
        )}
      </div>
      <p className="text-sm text-stone-600">JPEG, PNG or WebP. Resized to 1200px before upload.</p>
      {error && <p className="text-sm text-red-800">{error}</p>}
    </div>
  );
}
