// The customer page for a company: rooms → analyze → prices → quote request. Public (no account).
// Company info and the catalog are read on the server through the repo (customers have no direct
// table access); the browser then talks only to the /api/c/<slug>/... routes.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import CustomerApp from "@/components/customer/CustomerApp";
import { loadBranding } from "@/lib/branding";
import { SlugSchema } from "@/lib/quote/schema";
import { toPublicCatalog } from "@/lib/server/handlers/catalog";
import { createSupabaseRepo } from "@/lib/server/repo";
import { getAdminClient } from "@/lib/supabase/admin";
import { demoCompanySlug, publicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Flooring estimate" };

export default function CustomerPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 pb-6 pt-4">
      <Suspense fallback={<p className="py-10 text-center text-stone-600">Loading…</p>}>
        <Customer params={params} />
      </Suspense>
    </div>
  );
}

async function Customer({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;
  if (!SlugSchema.safeParse(slug).success) notFound();
  const repo = createSupabaseRepo(getAdminClient());
  const company = await repo.findActiveCompanyBySlug(slug);
  if (!company) notFound();
  const catalog = toPublicCatalog(company, await repo.listActiveProducts(company.id), publicEnv().url);
  const c = catalog.company;
  return (
    <>
      <header className="mb-4 flex items-center gap-3">
        {c.logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- company logo from public storage
          <img src={c.logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-contain" />
        )}
        <p className="min-w-0 truncate text-lg font-bold" data-testid="customer-company">
          {c.name}
        </p>
      </header>
      <main className="flex-1">
        {catalog.products.length === 0 ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-white p-5 text-center ring-1 ring-stone-200" data-testid="not-available">
            <h1 className="text-xl font-bold">Online estimates aren&apos;t available yet</h1>
            <p className="text-base text-stone-600">Please contact {c.name} directly.</p>
            {c.contactPhone && (
              <a href={`tel:${c.contactPhone.replace(/[^\d+]/g, "")}`} className="font-semibold text-sky-800">
                {c.contactPhone}
              </a>
            )}
            {c.contactEmail && (
              <a href={`mailto:${c.contactEmail}`} className="break-all font-semibold text-sky-800">
                {c.contactEmail}
              </a>
            )}
          </div>
        ) : (
          <CustomerApp slug={c.slug} initialCatalog={catalog} isDemo={c.slug === demoCompanySlug()} />
        )}
      </main>
      <footer className="mt-10 text-center text-xs text-stone-500">Powered by {loadBranding().appName}</footer>
    </>
  );
}
