"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/company/quotes", label: "Quotes" },
  { href: "/company/flooring", label: "Flooring" },
  { href: "/company/settings", label: "Settings" },
  { href: "/company/link", label: "Customer link" },
];

export default function NavTabs({ newCount }: { newCount: number }) {
  const path = usePathname();
  return (
    <nav aria-label="Dashboard" className="grid grid-cols-4 gap-1 rounded-xl bg-stone-100 p-1">
      {TABS.map((t) => {
        const active = path === t.href || path.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 items-center justify-center gap-1 rounded-lg px-1 text-center text-sm font-semibold leading-tight ${active ? "bg-white text-stone-900 shadow-sm" : "text-stone-600 active:bg-stone-200"}`}
          >
            {t.label}
            {t.href === "/company/quotes" && newCount > 0 && (
              <span aria-label={`${newCount} new`} data-testid="new-badge" className="rounded-full bg-[var(--brand)] px-1.5 text-xs text-[var(--brand-text)]">
                {newCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
