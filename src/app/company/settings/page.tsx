import type { Metadata } from "next";
import { Suspense } from "react";
import CompanySettingsForm from "@/components/dashboard/CompanySettingsForm";
import PasswordForm from "@/components/dashboard/PasswordForm";
import { wasteToPercentText } from "@/lib/dashboard/forms";
import { requireCompany } from "@/lib/dashboard/session";
import { publicAssetUrl } from "@/lib/storage-buckets";
import { publicEnv } from "@/lib/supabase/env";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <h1 className="text-2xl font-bold">Settings</h1>
      <Suspense fallback={<p className="text-stone-600">Loading…</p>}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const { ctx } = await requireCompany();
  const c = ctx.company;
  return (
    <>
      <section aria-labelledby="company-h" className="rounded-2xl bg-white p-4 ring-1 ring-stone-200 sm:p-5">
        <h2 id="company-h" className="mb-4 text-lg font-bold">
          Company
        </h2>
        <CompanySettingsForm
          companyId={c.id}
          canEdit={ctx.role === "owner"}
          logoUrl={publicAssetUrl(publicEnv().url, c.logo_path)}
          initial={{ name: c.name, contactEmail: c.contact_email ?? "", contactPhone: c.contact_phone ?? "", wastePercent: wasteToPercentText(c.waste_pct) }}
        />
      </section>
      <section aria-labelledby="account-h" className="rounded-2xl bg-white p-4 ring-1 ring-stone-200 sm:p-5">
        <h2 id="account-h" className="text-lg font-bold">
          Your account
        </h2>
        <p className="mb-4 text-sm text-stone-600">
          {ctx.email} · {ctx.role === "owner" ? "Owner" : "Staff"}
        </p>
        <PasswordForm />
      </section>
    </>
  );
}
