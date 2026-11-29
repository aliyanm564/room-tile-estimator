import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import ProductActions from "@/components/dashboard/ProductActions";
import { listProducts } from "@/lib/dashboard/data";
import { formatPricePerSqft, soldByLabel, typeLabel } from "@/lib/dashboard/display";
import { requireCompany } from "@/lib/dashboard/session";
import { publicAssetUrl } from "@/lib/storage-buckets";
import { publicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Flooring" };

export default function FlooringPage() {
  return (
    <Suspense fallback={<p className="text-stone-600">Loading your flooring…</p>}>
      <FlooringList />
    </Suspense>
  );
}

async function FlooringList() {
  const { db, ctx } = await requireCompany();
  const products = await listProducts(db, ctx.company.id);
  const url = publicEnv().url;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">Flooring</h1>
          <p className="text-sm text-stone-600">The options and prices your customers see, in this order.</p>
        </div>
        <Link href="/company/flooring/new" className="inline-flex min-h-12 items-center rounded-xl bg-[var(--brand)] px-4 text-base font-semibold text-[var(--brand-text)]">
          + Add flooring
        </Link>
      </div>
      {products.length === 0 ? (
        <div className="rounded-2xl bg-white p-6 text-center ring-1 ring-stone-200">
          <p className="text-lg font-semibold">No flooring yet</p>
          <p className="mt-1 text-stone-600">Add the floors you sell, with your prices. Customers will choose from this list.</p>
          <Link href="/company/flooring/new" className="mt-4 inline-flex min-h-12 items-center rounded-xl bg-[var(--brand)] px-4 font-semibold text-[var(--brand-text)]">
            Add your first flooring
          </Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Flooring list">
          {products.map((p, i) => {
            const img = publicAssetUrl(url, p.image_path);
            return (
              <li key={p.id} data-testid="product-row" className={`flex flex-col gap-3 rounded-2xl bg-white p-3 ring-1 sm:p-4 ${p.active ? "ring-stone-200" : "ring-stone-300 bg-stone-50"}`}>
                <div className="flex gap-3">
                  <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-stone-100 ring-1 ring-stone-200">
                    {img ? (
                      // eslint-disable-next-line @next/next/no-img-element -- product image from public storage
                      <img src={img} alt="" className={`h-full w-full object-cover ${p.active ? "" : "opacity-60"}`} />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs text-stone-500">No image</div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-base font-semibold">{p.name}</p>
                    <p className="text-sm text-stone-600">
                      {typeLabel(p.type)}
                      {p.size_label ? ` · ${p.size_label}` : ""}
                    </p>
                    <p className="text-sm text-stone-800 tabular-nums">{formatPricePerSqft(p.material_price_per_sqft, p.install_price_per_sqft)}</p>
                    <p className="text-sm text-stone-600">{soldByLabel(p.sqft_per_box)}</p>
                    {!p.active && (
                      <span className="mt-1 inline-block rounded-full bg-stone-200 px-2 py-0.5 text-xs font-semibold text-stone-800" data-testid="hidden-label">
                        Hidden from customers
                      </span>
                    )}
                  </div>
                </div>
                <ProductActions id={p.id} name={p.name} visible={p.active} isFirst={i === 0} isLast={i === products.length - 1} />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
