"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { deleteProductAction, moveProductAction, setProductVisibleAction } from "@/app/company/actions";

const btn = "min-h-11 rounded-lg px-3 text-sm font-semibold ring-1 disabled:opacity-40";

export default function ProductActions({ id, name, visible, isFirst, isLast }: { id: string; name: string; visible: boolean; isFirst: boolean; isLast: boolean }) {
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; message?: string }>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.message ?? "Something went wrong. Please try again.");
    });

  if (confirming) {
    return (
      <div role="alertdialog" aria-label={`Delete ${name}?`} className="flex flex-col gap-2 rounded-xl bg-red-50 p-3 ring-1 ring-red-200">
        <p className="text-sm text-red-950">
          <strong>Delete “{name}”?</strong> Customers won&apos;t see it anymore. Quotes you already received keep their saved prices.
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => run(() => deleteProductAction(id))} className={`${btn} bg-red-700 text-white ring-red-700`}>
            {pending ? "Deleting…" : "Yes, delete"}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className={`${btn} bg-white text-stone-800 ring-stone-300`}>
            Cancel
          </button>
        </div>
        {error && <p className="text-sm text-red-800">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        <Link href={`/company/flooring/${id}`} className={`${btn} inline-flex items-center bg-white text-sky-800 ring-sky-300`}>
          Edit
        </Link>
        <button type="button" disabled={pending} onClick={() => run(() => setProductVisibleAction(id, !visible))} className={`${btn} bg-white text-stone-800 ring-stone-300`}>
          {visible ? "Hide from customers" : "Show to customers"}
        </button>
        <button type="button" aria-label={`Move ${name} up`} disabled={pending || isFirst} onClick={() => run(() => moveProductAction(id, "up"))} className={`${btn} w-11 bg-white text-stone-800 ring-stone-300`}>
          ↑
        </button>
        <button type="button" aria-label={`Move ${name} down`} disabled={pending || isLast} onClick={() => run(() => moveProductAction(id, "down"))} className={`${btn} w-11 bg-white text-stone-800 ring-stone-300`}>
          ↓
        </button>
        <button type="button" onClick={() => setConfirming(true)} className={`${btn} bg-white text-red-800 ring-red-300`}>
          Delete
        </button>
      </div>
      {error && <p className="text-sm text-red-800">{error}</p>}
    </div>
  );
}
