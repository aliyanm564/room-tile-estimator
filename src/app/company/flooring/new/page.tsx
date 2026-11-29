import Link from "next/link";
import type { Metadata } from "next";
import { Suspense } from "react";
import ProductForm from "@/components/dashboard/ProductForm";
import { requireCompany } from "@/lib/dashboard/session";

export const metadata: Metadata = { title: "Add flooring" };

const EMPTY = { name: "", type: "hardwood", sizeLabel: "", soldByBox: true, sqftPerBox: "", materialPrice: "", installPrice: "", visible: true };

export default function NewProductPage() {
  return (
    <>
      <Link href="/company/flooring" className="-ml-2 inline-flex min-h-11 items-center rounded-lg px-2 text-base font-medium text-stone-700">
        ← Flooring
      </Link>
      <h1 className="text-2xl font-bold">Add flooring</h1>
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <NewForm />
      </Suspense>
    </>
  );
}

async function NewForm() {
  const { ctx } = await requireCompany();
  return <ProductForm companyId={ctx.company.id} initial={EMPTY} imageUrl={null} />;
}
