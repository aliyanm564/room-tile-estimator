import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import ProductForm from "@/components/dashboard/ProductForm";
import { getProduct } from "@/lib/dashboard/data";
import { requireCompany } from "@/lib/dashboard/session";
import { publicAssetUrl } from "@/lib/storage-buckets";
import { publicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Edit flooring" };

export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <>
      <Link href="/company/flooring" className="-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-base font-medium text-stone-700">
        ← Flooring
      </Link>
      <h1 className="text-2xl font-bold">Edit flooring</h1>
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <EditForm params={params} />
      </Suspense>
    </>
  );
}

async function EditForm({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db, ctx } = await requireCompany();
  const p = await getProduct(db, ctx.company.id, id);
  if (!p) notFound();
  return (
    <ProductForm
      companyId={ctx.company.id}
      productId={p.id}
      imageUrl={publicAssetUrl(publicEnv().url, p.image_path)}
      initial={{
        name: p.name,
        type: p.type,
        sizeLabel: p.size_label ?? "",
        soldByBox: p.sqft_per_box !== null,
        sqftPerBox: p.sqft_per_box === null ? "" : String(p.sqft_per_box),
        materialPrice: p.material_price_per_sqft.toFixed(2),
        installPrice: p.install_price_per_sqft === null ? "" : p.install_price_per_sqft.toFixed(2),
        visible: p.active,
      }}
    />
  );
}
