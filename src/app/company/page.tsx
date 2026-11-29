// Placeholder company page (the dashboard comes in a later phase). It proves auth + data isolation:
// everything here is read WITH THE USER'S SESSION through row-level security, never the secret key.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { logout } from "../login/actions";

export const metadata: Metadata = { title: "Your company" };

export default function CompanyPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-6 px-4 py-10">
      <Suspense fallback={<p className="text-stone-600">Loading your company…</p>}>
        <CompanyDetails />
      </Suspense>
    </main>
  );
}

async function CompanyDetails() {
  // Request-time only: the session check reads the clock (token expiry), which can't be prerendered.
  await connection();
  const supabase = await createServerSupabase();
  // getClaims() verifies the session token's signature (never trust getSession() on the server).
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/login");

  const { data: membership, error } = await supabase
    .from("company_members")
    .select("role, companies(id, name, slug, active)")
    .eq("user_id", userId)
    .maybeSingle();
  const company = membership?.companies as unknown as { id: string; name: string; slug: string; active: boolean } | null;

  const { count } = company
    ? await supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", company.id)
    : { count: null };

  return (
    <>
      <div>
        <p className="text-sm text-stone-600">Logged in as {String(auth?.claims?.email ?? "")}</p>
        {company ? (
          <>
            <h1 className="mt-1 text-3xl font-bold" data-testid="company-name">
              {company.name}
            </h1>
            <p className="mt-2 text-base text-stone-700">
              <span data-testid="product-count">{count ?? 0}</span> product{count === 1 ? "" : "s"} in your catalog · role: {membership?.role}
            </p>
            <p className="mt-1 text-sm text-stone-600">Customer link: /c/{company.slug}</p>
            {!company.active && <p className="mt-2 text-sm text-amber-800">This company is inactive; customers can&apos;t use its link.</p>}
          </>
        ) : (
          <p className="mt-2 text-base text-stone-700" role="alert">
            {error ? "We couldn't load your company. Please try again." : "Your account isn't linked to a company yet. Contact the platform admins."}
          </p>
        )}
      </div>
      <p className="rounded-xl bg-stone-100 p-3 text-sm text-stone-700">The company dashboard (catalog, quote requests) is coming next.</p>
      <form action={logout}>
        <button type="submit" className="min-h-12 rounded-xl px-4 text-base font-semibold text-stone-800 ring-1 ring-stone-300">
          Log out
        </button>
      </form>
    </>
  );
}
