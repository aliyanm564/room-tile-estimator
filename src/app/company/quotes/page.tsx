import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Badge, type BadgeTone } from "@/components/common/ui";
import { listQuotes } from "@/lib/dashboard/data";
import { formatDate, photoStatusLabel, QUOTE_STATUS_LABELS, QUOTE_STATUSES, type QuoteStatus } from "@/lib/dashboard/display";
import { requireCompany } from "@/lib/dashboard/session";
import { formatCostRange, formatCurrency, formatNumber } from "@/lib/format";

export const metadata: Metadata = { title: "Quotes" };

const STATUS_TONE: Record<QuoteStatus, BadgeTone> = { new: "blue", contacted: "amber", closed: "grey" };

export default function QuotesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <>
      <h1 className="text-2xl font-bold">Quotes</h1>
      <Suspense fallback={<p className="text-stone-600">Loading quotes…</p>}>
        <QuoteList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function QuoteList({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const sp = await searchParams;
  const filter = (QUOTE_STATUSES as string[]).includes(sp.status ?? "") ? (sp.status as QuoteStatus) : null;
  const { db, ctx } = await requireCompany();
  const quotes = await listQuotes(db, ctx.company.id, filter);
  const now = new Date();
  const tabs: { label: string; value: QuoteStatus | null }[] = [{ label: "All", value: null }, ...QUOTE_STATUSES.map((s) => ({ label: QUOTE_STATUS_LABELS[s], value: s }))];

  return (
    <>
      <nav aria-label="Filter by status" className="flex gap-1 overflow-x-auto">
        {tabs.map((t) => (
          <Link
            key={t.label}
            href={t.value ? `/company/quotes?status=${t.value}` : "/company/quotes"}
            aria-current={filter === t.value ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center rounded-full px-4 text-sm font-semibold ring-1 ${filter === t.value ? "bg-stone-900 text-white ring-stone-900" : "bg-white text-stone-700 ring-stone-300"}`}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {quotes.length === 0 ? (
        <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-stone-200">
          <p className="text-lg font-semibold">{filter ? `No ${QUOTE_STATUS_LABELS[filter].toLowerCase()} quotes` : "No quote requests yet"}</p>
          <p className="mt-1 text-stone-600">
            {filter ? "Try another filter." : "When customers use your customer link to request a quote, it shows up here."}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Quote requests">
          {quotes.map((q) => (
            <li key={q.id}>
              <Link href={`/company/quotes/${q.id}`} data-testid="quote-row" className="flex flex-col gap-1 rounded-2xl bg-white p-4 ring-1 ring-stone-200 active:bg-stone-50">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-base font-semibold">{q.customer_name}</p>
                    <p className="text-sm text-stone-600">{formatDate(q.created_at)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-lg font-bold tabular-nums">{q.total_likely !== null ? formatCurrency(Number(q.total_likely)) : "—"}</p>
                    {q.total_low !== null && q.total_high !== null && q.total_low !== q.total_high && (
                      <p className="text-xs text-stone-500 tabular-nums">{formatCostRange({ low: Number(q.total_low), high: Number(q.total_high) })}</p>
                    )}
                  </div>
                </div>
                <p className="text-sm text-stone-700">
                  {q.room_count} room{q.room_count === 1 ? "" : "s"}
                  {q.area_likely !== null && ` · ${formatNumber(Number(q.area_likely))} sq ft`}
                  {q.product_name && ` · ${q.product_name}`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={STATUS_TONE[q.status]}>{QUOTE_STATUS_LABELS[q.status]}</Badge>
                  {q.is_sample === true && (
                    <span data-testid="sample-badge">
                      <Badge tone="orange">Sample</Badge>
                    </span>
                  )}
                  <span className="text-xs text-stone-600">{photoStatusLabel(q, now)}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
