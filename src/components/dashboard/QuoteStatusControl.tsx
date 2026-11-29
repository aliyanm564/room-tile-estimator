"use client";

import { useState, useTransition } from "react";
import { setQuoteStatusAction } from "@/app/company/actions";
import { QUOTE_STATUSES, QUOTE_STATUS_LABELS, type QuoteStatus } from "@/lib/dashboard/display";

export default function QuoteStatusControl({ id, status }: { id: string; status: QuoteStatus }) {
  const [current, setCurrent] = useState(status);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const change = (s: QuoteStatus) =>
    start(async () => {
      const before = current;
      setCurrent(s);
      setError(null);
      const r = await setQuoteStatusAction(id, s);
      if (!r.ok) {
        setCurrent(before);
        setError(r.message ?? "Couldn't change the status.");
      }
    });

  return (
    <div className="flex flex-col gap-1">
      <div role="radiogroup" aria-label="Quote status" className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1">
        {QUOTE_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={current === s}
            disabled={pending}
            onClick={() => current !== s && change(s)}
            className={`min-h-11 rounded-lg text-sm font-semibold ${current === s ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 active:bg-stone-200"}`}
          >
            {QUOTE_STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-800">{error}</p>}
    </div>
  );
}
