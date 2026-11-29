import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDashboard } from "@/lib/dashboard/session";

export default function CompanyHome() {
  return (
    <Suspense fallback={null}>
      <Home />
    </Suspense>
  );
}

async function Home() {
  const { ctx } = await getDashboard();
  if (ctx) redirect("/company/quotes");
  return (
    <p role="alert" className="rounded-xl bg-amber-50 p-4 text-base text-amber-950 ring-1 ring-amber-200">
      Your account isn&apos;t linked to a company yet. Please contact the people who set up your account.
    </p>
  );
}
