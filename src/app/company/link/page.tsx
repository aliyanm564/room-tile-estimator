import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import CustomerLinkPanel from "@/components/dashboard/CustomerLinkPanel";
import { customerUrl } from "@/lib/dashboard/links";
import { requireCompany } from "@/lib/dashboard/session";

export const metadata: Metadata = { title: "Customer link" };

export default function LinkPage() {
  return (
    <>
      <h1 className="text-2xl font-bold">Customer link</h1>
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <LinkPanel />
      </Suspense>
    </>
  );
}

async function LinkPanel() {
  const { ctx } = await requireCompany();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || /^\d/.test(host) ? "http" : "https");
  const url = customerUrl(ctx.company.slug, `${proto}://${host}`);
  return (
    <>
      <section className="rounded-2xl bg-white p-4 ring-1 ring-stone-200 sm:p-5">
        <p className="mb-4 text-base text-stone-700">
          Share this link with customers: on your website, in emails and texts, or as a QR code. With it, customers will be able to add their rooms with photos,
          get the sizes measured, see your flooring options with total prices, and send you a quote request.
        </p>
        <CustomerLinkPanel url={url} slug={ctx.company.slug} />
      </section>
      {!ctx.company.active && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-amber-200">Your company is paused, so this link doesn&apos;t work for customers right now.</p>
      )}
    </>
  );
}
