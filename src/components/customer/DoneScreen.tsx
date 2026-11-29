"use client";

import type { Confirmation } from "@/lib/customer/draft";
import { formatCurrency, formatNumber } from "@/lib/format";
import type { PublicCatalog } from "@/lib/server/handlers/catalog";
import { PrimaryButton } from "../common/ui";

export default function DoneScreen({ company, confirmation: c, onStartNew }: { company: PublicCatalog["company"]; confirmation: Confirmation; onStartNew: () => void }) {
  const s = c.summary;
  const saved = s.totalCost?.likely ?? null;
  const changed = saved !== null && c.shownTotal !== null && Math.abs(saved - c.shownTotal) >= 0.01;
  return (
    <div className="flex flex-col gap-4" data-testid="confirmation">
      <h1 className="text-2xl font-bold">Thanks, {company.name} will contact you</h1>
      <dl className="flex flex-col gap-2 rounded-2xl bg-white p-4 text-base ring-1 ring-stone-200">
        <Row label="Rooms">{s.roomCount}</Row>
        {s.areaSqft && <Row label="Floor area">{formatNumber(s.areaSqft.likely)} sq ft</Row>}
        {s.productName && <Row label="Flooring">{s.productName}</Row>}
        {saved !== null && (
          <Row label="Estimated total">
            <strong data-testid="saved-total">{formatCurrency(saved)}</strong>
          </Row>
        )}
      </dl>
      {changed && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-amber-200">The price was updated to the company&apos;s current price.</p>}
      {c.photosNotUploaded > 0 && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-amber-200">
          {c.photosNotUploaded} photo{c.photosNotUploaded === 1 ? "" : "s"} didn&apos;t upload. Your request was still sent.
        </p>
      )}
      {(company.contactPhone || company.contactEmail) && (
        <div className="text-base">
          <p className="text-sm text-stone-600">Questions? Contact {company.name}:</p>
          {company.contactPhone && (
            <a href={`tel:${company.contactPhone.replace(/[^\d+]/g, "")}`} className="block min-h-11 py-2 font-semibold text-sky-800">
              {company.contactPhone}
            </a>
          )}
          {company.contactEmail && (
            <a href={`mailto:${company.contactEmail}`} className="block min-h-11 break-all py-2 font-semibold text-sky-800">
              {company.contactEmail}
            </a>
          )}
        </div>
      )}
      <PrimaryButton onClick={onStartNew}>Start a new estimate</PrimaryButton>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-stone-600">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
