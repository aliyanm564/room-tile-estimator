import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import NavTabs from "@/components/dashboard/NavTabs";
import { countNewQuotes } from "@/lib/dashboard/data";
import { getDashboard } from "@/lib/dashboard/session";
import { publicAssetUrl } from "@/lib/storage-buckets";
import { publicEnv } from "@/lib/supabase/env";
import { logout } from "../login/actions";

export const metadata: Metadata = { title: { default: "Dashboard", template: "%s · Dashboard" } };

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pb-16 pt-4">
      <Suspense fallback={<div className="h-28 animate-pulse rounded-2xl bg-stone-100" />}>
        <Header />
      </Suspense>
      <main className="flex flex-col gap-4">{children}</main>
    </div>
  );
}

async function Header() {
  const { db, ctx, email } = await getDashboard();
  const newCount = ctx ? await countNewQuotes(db, ctx.company.id) : 0;
  const logoUrl = ctx ? publicAssetUrl(publicEnv().url, ctx.company.logo_path) : null;
  return (
    <header className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- company logo from public storage
            <img src={logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-lg object-contain" />
          )}
          <div className="min-w-0">
            <p className="truncate text-lg font-bold" data-testid="company-name">
              {ctx?.company.name ?? "Your account"}
            </p>
            <p className="truncate text-xs text-stone-600">{email}</p>
          </div>
        </div>
        <form action={logout}>
          <button type="submit" className="min-h-11 shrink-0 rounded-xl px-3 text-sm font-semibold text-stone-700 ring-1 ring-stone-300 active:bg-stone-100">
            Log out
          </button>
        </form>
      </div>
      {ctx && <NavTabs newCount={newCount} />}
    </header>
  );
}
