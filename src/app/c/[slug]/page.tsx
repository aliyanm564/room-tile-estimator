// Customer page placeholder (the real customer flow is phase 6c). Public: reads only the company's
// public info through the server-side repo (customers have no direct table access).
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SlugSchema } from "@/lib/quote/schema";
import { createSupabaseRepo } from "@/lib/server/repo";
import { publicAssetUrl } from "@/lib/storage-buckets";
import { getAdminClient } from "@/lib/supabase/admin";
import { publicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Flooring quote" };

export default function CustomerPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col items-center justify-center gap-4 px-4 py-10 text-center">
      <Suspense fallback={null}>
        <ComingSoon params={params} />
      </Suspense>
    </main>
  );
}

async function ComingSoon({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  if (!SlugSchema.safeParse(slug).success) notFound();
  const company = await createSupabaseRepo(getAdminClient()).findActiveCompanyBySlug(slug);
  if (!company) notFound();
  const logo = publicAssetUrl(publicEnv().url, company.logo_path);
  return (
    <>
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element -- company logo from public storage
        <img src={logo} alt="" className="h-20 w-auto max-w-[60%] object-contain" />
      )}
      <h1 className="text-2xl font-bold" data-testid="customer-company">
        {company.name}
      </h1>
      <p className="text-lg text-stone-700">Online flooring quotes are coming soon.</p>
      <p className="text-base text-stone-600">
        Soon you&apos;ll be able to add your rooms with photos, see flooring options with total prices, and request a quote here.
        {company.contact_phone || company.contact_email ? " For now, contact us directly:" : ""}
      </p>
      {company.contact_phone && <p className="text-base font-semibold">{company.contact_phone}</p>}
      {company.contact_email && <p className="text-base font-semibold">{company.contact_email}</p>}
    </>
  );
}
