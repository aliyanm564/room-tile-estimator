import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { SourceBadge } from "@/components/common/ui";
import QuoteStatusControl from "@/components/dashboard/QuoteStatusControl";
import type { Estimate } from "@/lib/estimate/merge";
import { getQuote, quotePhotoUrls, type QuotePhoto } from "@/lib/dashboard/data";
import { formatDate, formatDateTime, formatPricePerSqft, photoStatusLabel, soldByLabel, telHref, typeLabel, type QuoteStatus } from "@/lib/dashboard/display";
import { requireCompany } from "@/lib/dashboard/session";
import { formatAreaValue, formatCostRange, formatCurrency, formatLength, formatNumber, formatPercent, formatRange } from "@/lib/format";
import type { ProductSnapshot, QuoteTotals, RoomPricing } from "@/lib/quote/pricing";
import type { ResultRange } from "@/types";

export const metadata: Metadata = { title: "Quote" };

interface RoomSnapshot {
  name: string;
  photoCount: number;
  result: RoomPricing;
}

export default function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <Link href="/company/quotes" className="-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-base font-medium text-stone-700">
        ← Quotes
      </Link>
      <Suspense fallback={<p className="text-stone-600">Loading quote…</p>}>
        <QuoteDetail params={params} />
      </Suspense>
    </>
  );
}

const money = (r: ResultRange, isRange: boolean) => (
  <>
    <span className="font-semibold tabular-nums">{formatCurrency(r.likely)}</span>
    {isRange && r.low !== r.high && <span className="block text-xs text-stone-500 tabular-nums">{formatCostRange(r)}</span>}
  </>
);
const area = (r: ResultRange, isRange: boolean) => (
  <>
    <span className="font-semibold tabular-nums">{formatAreaValue(r.likely, "imperial")}</span>
    {isRange && r.low !== r.high && <span className="block text-xs text-stone-500 tabular-nums">{formatRange(r)} sq ft</span>}
  </>
);

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-stone-100 py-2 last:border-0">
      <dt className="text-sm text-stone-700">{label}</dt>
      <dd className="text-right text-base">{children}</dd>
    </div>
  );
}

async function QuoteDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, ctx } = await requireCompany();
  const q = await getQuote(db, ctx.company.id, id);
  if (!q) notFound();
  const photos = await quotePhotoUrls(db, ctx.company.id, q.id);
  const rooms = q.rooms as RoomSnapshot[];
  const product = q.product as ProductSnapshot;
  const t = q.totals as QuoteTotals;
  const photosByRoom = new Map<number, QuotePhoto[]>();
  for (const p of photos) photosByRoom.set(p.roomIndex, [...(photosByRoom.get(p.roomIndex) ?? []), p]);
  const photoDeleted = q.photos_delete_after && new Date(q.photos_delete_after) <= new Date();

  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2">
        {(t as { sample?: boolean }).sample === true && (
          <p className="rounded-xl bg-orange-50 p-3 text-sm text-orange-950 ring-1 ring-orange-200" data-testid="sample-banner">
            <strong>Sample quote.</strong> Sent with &quot;Try with a sample home&quot; on your demo page, not from a real customer&apos;s rooms.
          </p>
        )}
        <h1 className="break-words text-2xl font-bold">{q.customer_name}</h1>
        <p className="text-sm text-stone-600">Received {formatDateTime(q.created_at)}</p>
        <QuoteStatusControl id={q.id} status={q.status as QuoteStatus} />
      </header>

      <section aria-label="Contact" className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <h2 className="text-lg font-bold">Contact</h2>
        <div className="flex flex-wrap gap-2">
          {q.customer_phone && (
            <a href={telHref(q.customer_phone)} className="inline-flex min-h-12 items-center rounded-xl bg-[var(--brand)] px-4 font-semibold text-[var(--brand-text)]">
              Call {q.customer_phone}
            </a>
          )}
          {q.customer_email && (
            <a href={`mailto:${q.customer_email}`} className="inline-flex min-h-12 items-center break-all rounded-xl bg-white px-4 font-semibold ring-1 ring-stone-300">
              Email {q.customer_email}
            </a>
          )}
        </div>
        {q.message && <p className="whitespace-pre-wrap rounded-xl bg-stone-50 p-3 text-base text-stone-800">“{q.message}”</p>}
      </section>

      <section aria-label="Flooring" className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <h2 className="text-lg font-bold">Chosen flooring</h2>
        <p className="mt-1 text-base font-semibold">{product.name}</p>
        <p className="text-sm text-stone-600">
          {typeLabel(product.type)}
          {product.sizeLabel ? ` · ${product.sizeLabel}` : ""} · {soldByLabel(product.sqftPerBox)}
        </p>
        <p className="text-sm text-stone-800 tabular-nums">{formatPricePerSqft(product.materialPricePerSqft, product.installPricePerSqft)}</p>
        <p className="mt-1 text-xs text-stone-500">Prices as of {formatDate(product.capturedAt)}, when the customer sent the request.</p>
      </section>

      <section aria-label="Totals" className="rounded-2xl bg-white p-4 ring-1 ring-stone-200">
        <h2 className="text-lg font-bold">Totals</h2>
        <dl className="mt-1">
          <Row label="Floor area">{area(t.areaSqft, t.isRange)}</Row>
          <Row label={`With ${formatPercent(t.wastePct)} extra for cuts`}>{area(t.sqftNeeded, t.isRange)}</Row>
          {t.boxes && (
            <Row label="Boxes">
              <span className="font-semibold tabular-nums">{t.boxes.likely}</span>
              {t.isRange && t.boxes.low !== t.boxes.high && <span className="block text-xs text-stone-500 tabular-nums">{formatRange(t.boxes)}</span>}
            </Row>
          )}
          <Row label="Material">{money(t.materialCost, t.isRange)}</Row>
          {t.installCost && <Row label="Installation">{money(t.installCost, t.isRange)}</Row>}
          <Row label="Total">
            <span className="text-xl">{money(t.totalCost, t.isRange)}</span>
          </Row>
        </dl>
        <p className="mt-2 text-xs text-stone-500">Before tax. Estimated sizes show a likely amount and a range.</p>
      </section>

      <section aria-label="Rooms" className="flex flex-col gap-3">
        <h2 className="text-lg font-bold">
          Rooms ({rooms.length}) · <span className="font-normal text-stone-600">{photoStatusLabel(q, new Date())}</span>
        </h2>
        {q.photos_delete_after && (
          <p className="text-sm text-stone-600">{photoDeleted ? "Photos were deleted after 30 days." : `Photos will be deleted on ${formatDate(q.photos_delete_after)}.`}</p>
        )}
        {rooms.map((room, i) => (
          <RoomCard key={i} room={room} photos={photosByRoom.get(i) ?? []} />
        ))}
      </section>
    </article>
  );
}

function RoomCard({ room, photos }: { room: RoomSnapshot; photos: QuotePhoto[] }) {
  const r = room.result;
  const items = (r.items as Estimate["items"]).filter((i) => !i.removed);
  const estimated = r.areaSqft.low !== r.areaSqft.high;
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-1 ring-stone-200" data-testid="quote-room">
      <div className="flex items-start justify-between gap-3">
        <h3 className="break-words text-base font-semibold">{room.name}</h3>
        <p className="shrink-0 text-right">
          <span className="font-semibold tabular-nums">{formatNumber(r.areaSqft.likely)} sq ft</span>
          {estimated && <span className="block text-xs text-stone-500 tabular-nums">{formatRange(r.areaSqft)} sq ft</span>}
        </p>
      </div>
      {r.main ? (
        <ul className="flex flex-col gap-1 text-sm">
          <li className="flex flex-wrap items-center gap-2">
            Longer wall: <span className="tabular-nums">{formatLength(r.main.longer.ft.likely, "imperial")}</span> <SourceBadge source={r.main.longer.source} />
          </li>
          <li className="flex flex-wrap items-center gap-2">
            Shorter wall: <span className="tabular-nums">{formatLength(r.main.shorter.ft.likely, "imperial")}</span> <SourceBadge source={r.main.shorter.source} />
          </li>
        </ul>
      ) : (
        <p className="text-sm text-stone-700">Not a simple rectangle; size estimated from photos.</p>
      )}
      {items.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-stone-700" aria-label="Closets and built-ins">
          {items.map((it) => (
            <li key={it.key} className="flex flex-wrap items-center gap-2">
              {it.kind === "obstacle" ? "− " : "+ "}
              {it.label}: <span className="tabular-nums">{formatLength(it.widthFt.likely, "imperial")} × {formatLength(it.depthFt.likely, "imperial")}</span>
              <SourceBadge source={it.source} />
            </li>
          ))}
        </ul>
      )}
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" aria-label={`Photos of ${room.name}`}>
          {photos.map((p) => (
            <li key={`${p.roomIndex}-${p.position}`}>
              <a href={p.url} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg ring-1 ring-stone-200">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                <img src={p.url} alt={`${room.name} photo ${p.position + 1}`} loading="lazy" className="aspect-[4/3] w-full object-cover" data-testid="quote-photo" />
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
