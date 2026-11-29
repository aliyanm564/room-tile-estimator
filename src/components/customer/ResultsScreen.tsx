"use client";

import { useEffect, useMemo, useState } from "react";
import type { Draft, DraftRoom } from "@/lib/customer/draft";
import { effectiveWalls, resultsReady, setAdjust, updateRoom } from "@/lib/customer/flow";
import { offers, roomEstimate, type ProductOffer } from "@/lib/customer/pricing";
import { typeLabel } from "@/lib/dashboard/display";
import type { Estimate } from "@/lib/estimate/merge";
import { formatAreaValue, formatCostRange, formatCurrency, formatHeadlineDims, formatNumber, formatPercent, formatRange } from "@/lib/format";
import type { ProductType } from "@/lib/quote/schema";
import type { PublicCatalog } from "@/lib/server/handlers/catalog";
import type { ResultRange, UnitSystem } from "@/types";
import AreaItemsEditor from "../common/AreaItemsEditor";
import { Notice, PrimaryButton } from "../common/ui";
import { navigate } from "./route";
import WallFields from "./WallFields";

const CONFIDENCE: Record<Estimate["confidence"], string> = { measured: "Measured", high: "High confidence", medium: "Medium confidence", low: "Low confidence" };

/** "About $3,450": cards show the likely total only, rounded to $10. */
export const formatAbout = (n: number) => `About ${formatCurrency(Math.round(n / 10) * 10).replace(/\.00$/, "")}`;

export default function ResultsScreen({
  draft,
  catalog,
  update,
  refreshCatalog,
  productMessage,
}: {
  draft: Draft;
  catalog: PublicCatalog;
  update: (f: (d: Draft) => Draft) => void;
  refreshCatalog: () => Promise<void>;
  productMessage?: string | null;
}) {
  useEffect(() => {
    void refreshCatalog(); // fresh prices and visibility
  }, [refreshCatalog]);

  const [open, setOpen] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<ProductType | null>(null);
  const units = draft.units;
  const ready = resultsReady(draft);
  const estimates = useMemo(() => new Map(draft.rooms.map((r) => [r.id, roomEstimate(r)])), [draft.rooms]);
  const priced = useMemo(() => (ready ? offers(draft, catalog.products, catalog.company.wastePct) : null), [ready, draft, catalog]);

  if (!ready || !priced) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="warn">Some rooms still need photos or measurements.</Notice>
        <PrimaryButton onClick={() => navigate({ name: "rooms" })}>Back to your rooms</PrimaryButton>
      </div>
    );
  }

  const totalArea = priced[0]?.totals.areaSqft ?? null;
  const types = [...new Set(catalog.products.map((p) => p.type))];
  const shown = typeFilter ? priced.filter((o) => o.product.type === typeFilter) : priced;

  return (
    <div className="flex flex-col gap-5">
      <a href="#/" className="-ml-2 inline-flex min-h-11 items-center self-start rounded-lg px-2 text-base font-medium text-stone-700">
        ← Your rooms
      </a>
      <section aria-labelledby="sizes-h" className="flex flex-col gap-2">
        <h1 id="sizes-h" className="text-2xl font-bold">
          Your home
        </h1>
        <ul className="flex flex-col gap-2">
          {draft.rooms.map((room) => (
            <RoomLine
              key={room.id}
              room={room}
              estimate={estimates.get(room.id) ?? null}
              units={units}
              open={open === room.id}
              onToggle={() => setOpen(open === room.id ? null : room.id)}
              onAdjust={(walls, edits) => update((d) => updateRoom(d, room.id, (r) => setAdjust(r, walls, edits)))}
            />
          ))}
        </ul>
        {totalArea && (
          <p className="flex items-baseline justify-between px-1 text-base">
            <span className="font-semibold">Total floor area</span>
            <span className="text-lg font-bold tabular-nums" data-testid="total-area">
              {formatAreaValue(totalArea.likely, units)}
            </span>
          </p>
        )}
      </section>

      <section aria-labelledby="flooring-h" className="flex flex-col gap-3">
        <h2 id="flooring-h" className="text-xl font-bold">
          Choose your flooring
        </h2>
        {productMessage && <Notice tone="warn">{productMessage}</Notice>}
        {catalog.products.length > 6 && (
          <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Filter by type">
            {[null, ...types].map((t) => (
              <button
                key={t ?? "all"}
                type="button"
                onClick={() => setTypeFilter(t)}
                aria-pressed={typeFilter === t}
                className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ring-1 ${typeFilter === t ? "bg-stone-900 text-white ring-stone-900" : "bg-white ring-stone-300"}`}
              >
                {t ? typeLabel(t) : "All"}
              </button>
            ))}
          </div>
        )}
        <ul className="flex flex-col gap-3" aria-label="Flooring options">
          {shown.map((o) => (
            <ProductCard
              key={o.product.id}
              offer={o}
              units={units}
              selected={draft.productId === o.product.id}
              onSelect={() => update((d) => ({ ...d, productId: d.productId === o.product.id ? null : o.product.id }))}
            />
          ))}
        </ul>
        {catalog.products.length === 0 && <Notice tone="warn">No flooring options are available right now.</Notice>}
        <p className="text-center text-sm text-stone-600">Final price confirmed after measuring.</p>
      </section>
    </div>
  );
}

function RoomLine({
  room,
  estimate: e,
  units,
  open,
  onToggle,
  onAdjust,
}: {
  room: DraftRoom;
  estimate: Estimate | null;
  units: UnitSystem;
  open: boolean;
  onToggle: () => void;
  onAdjust: (walls: DraftRoom["adjust"]["walls"], edits: DraftRoom["adjust"]["areaEdits"]) => void;
}) {
  if (!e) return null;
  const measured = e.confidence === "measured";
  const dims = e.main ? formatHeadlineDims(e.main.longer.ft.likely, e.main.shorter.ft.likely, units) : "About";
  return (
    <li className="rounded-2xl bg-white ring-1 ring-stone-200" data-testid="result-room">
      <div className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="min-w-0">
          <p className="break-words text-base font-semibold">{room.name}</p>
          <p className="text-sm text-stone-700 tabular-nums">
            {dims}
            {e.main ? " · " : " "}
            {formatAreaValue(e.result.areaSqft.likely, units)}{" "}
            <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${measured ? "bg-emerald-100 text-emerald-900" : "bg-stone-200 text-stone-700"}`}>{measured ? "measured" : "estimated"}</span>
          </p>
        </div>
        <button type="button" onClick={onToggle} aria-expanded={open} className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-sky-800 ring-1 ring-sky-300">
          {open ? "Done" : "Adjust"}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-4 border-t border-stone-100 px-4 py-4">
          <div>
            <p className="mb-2 text-sm font-semibold">Walls (wall to wall, without closets)</p>
            <WallFields key={units} walls={effectiveWalls(room)} units={units} selectOnFocus onChange={(w) => onAdjust(w, room.adjust.areaEdits)} />
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold">Closets and built-ins</p>
            <AreaItemsEditor items={e.items} edits={room.adjust.areaEdits} units={units} onChange={(edits) => onAdjust(room.adjust.walls, edits)} />
          </div>
          <details className="text-sm text-stone-700">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">Details</summary>
            <p>
              <strong>{CONFIDENCE[e.confidence]}.</strong> {e.confidenceReason}
            </p>
            {e.scaleFrom.length > 0 && <p className="mt-1">Scale from: {e.scaleFrom.join(", ")}</p>}
            {e.warnings.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {e.warnings.map((w, i) => (
                  <li key={i}>{w.message}</li>
                ))}
              </ul>
            )}
            {e.notes.length > 0 && (
              <ul className="mt-1 list-disc pl-5">
                {e.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            )}
          </details>
        </div>
      )}
    </li>
  );
}

const range = (r: ResultRange, isRange: boolean, fmt: (r: ResultRange) => string) => (isRange && r.low !== r.high ? <span className="block text-xs text-stone-500 tabular-nums">{fmt(r)}</span> : null);

function ProductCard({ offer, units, selected, onSelect }: { offer: ProductOffer; units: UnitSystem; selected: boolean; onSelect: () => void }) {
  const { product: p, totals: t } = offer;
  return (
    <li className={`overflow-hidden rounded-2xl bg-white ring-1 ${selected ? "ring-2 ring-[var(--brand)]" : "ring-stone-200"}`} data-testid="product-card">
      <button type="button" onClick={onSelect} aria-expanded={selected} className="flex w-full items-center gap-3 p-3 text-left">
        <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-stone-100">
          {p.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- product image from public storage
            <img src={p.imageUrl} alt="" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="break-words text-base font-semibold">{p.name}</p>
          <p className="text-sm text-stone-600">
            {typeLabel(p.type)}
            {p.sizeLabel ? ` · ${p.sizeLabel}` : ""}
          </p>
        </div>
        <p className="shrink-0 text-right text-base font-bold tabular-nums" data-testid="product-total">
          {formatAbout(t.totalCost.likely)}
        </p>
      </button>
      {selected && (
        <div className="border-t border-stone-100 px-4 pb-4 pt-3" data-testid="breakdown">
          <dl className="flex flex-col gap-2 text-sm">
            <Row label="Material">
              {formatCurrency(t.materialCost.likely)}
              {range(t.materialCost, t.isRange, formatCostRange)}
            </Row>
            {t.installCost && (
              <Row label="Installation">
                {formatCurrency(t.installCost.likely)}
                {range(t.installCost, t.isRange, formatCostRange)}
              </Row>
            )}
            <Row label={`Flooring needed (incl. ${formatPercent(t.wastePct)} for cuts)`}>
              {formatAreaValue(t.sqftNeeded.likely, units)}
              {range(t.sqftNeeded, t.isRange, (r) => `${formatRange(r, (n) => formatNumber(n))} sq ft`)}
            </Row>
            {t.boxes && (
              <Row label="Boxes">
                {t.boxes.likely}
                {range(t.boxes, t.isRange, (r) => formatRange(r))}
              </Row>
            )}
            <Row label="Total">
              <strong>{formatCurrency(t.totalCost.likely)}</strong>
              {range(t.totalCost, t.isRange, formatCostRange)}
            </Row>
          </dl>
          <PrimaryButton className="mt-4 w-full" onClick={() => navigate({ name: "request" })}>
            Request a quote
          </PrimaryButton>
        </div>
      )}
    </li>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-stone-700">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </div>
  );
}
