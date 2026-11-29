import Link from "next/link";
import { loadBranding } from "@/lib/branding";
import { demoCompanySlug } from "@/lib/supabase/env";

// Minimal landing page: the app name, company login, and the demo company's customer page.
export default function Home() {
  const branding = loadBranding();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-6 px-4 py-10 text-center">
      <div>
        <h1 className="text-3xl font-bold">{branding.appName}</h1>
        {branding.tagline && <p className="mt-2 text-base text-stone-600">{branding.tagline}</p>}
      </div>
      <div className="flex w-full flex-col gap-3">
        <Link href="/login" className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[var(--brand)] px-4 text-base font-semibold text-[var(--brand-text)]">
          Company login
        </Link>
        <Link href={`/c/${demoCompanySlug()}`} className="inline-flex min-h-12 items-center justify-center rounded-xl bg-white px-4 text-base font-semibold ring-1 ring-stone-300">
          Try the demo customer page
        </Link>
      </div>
    </main>
  );
}
