"use client";

import { useEffect, useRef, useState } from "react";
import { qrFileName, qrPngDataUrl } from "@/lib/dashboard/qr";

const btn = "inline-flex min-h-12 items-center justify-center rounded-xl px-4 text-base font-semibold";

/** Copies text; falls back to a hidden textarea where the Clipboard API isn't available (plain-http LAN pages). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  return ok;
}

export default function CustomerLinkPanel({ url, slug }: { url: string; slug: string }) {
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    qrPngDataUrl(url).then((d) => alive && setQr(d));
    return () => {
      alive = false;
      clearTimeout(timer.current);
    };
  }, [url]);

  async function copy() {
    const ok = await copyText(url);
    setCopied(ok ? "yes" : "failed");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 2500);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="break-all rounded-xl bg-stone-50 p-3 font-mono text-base ring-1 ring-stone-200" data-testid="customer-url">
        {url}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className={`${btn} bg-[var(--brand)] text-[var(--brand-text)]`}>
          Copy link
        </button>
        <a href={url} target="_blank" rel="noopener" className={`${btn} bg-white text-stone-900 ring-1 ring-stone-300`}>
          Open customer page
        </a>
      </div>
      <p role="status" aria-live="polite" className="min-h-5 text-sm text-emerald-800">
        {copied === "yes" ? "Link copied." : copied === "failed" ? "Couldn't copy. Select the link above and copy it." : ""}
      </p>
      <div className="flex flex-col items-start gap-3">
        <h3 className="text-base font-semibold">QR code</h3>
        <p className="text-sm text-stone-600">For flyers, business cards and showroom signs. Customers scan it with their phone camera.</p>
        <div className="rounded-xl bg-white p-2 ring-1 ring-stone-200">
          {qr ? (
            // eslint-disable-next-line @next/next/no-img-element -- generated data URL
            <img src={qr} alt={`QR code for ${url}`} width={200} height={200} className="h-[200px] w-[200px]" data-testid="qr-image" />
          ) : (
            <div className="h-[200px] w-[200px] animate-pulse rounded bg-stone-100" />
          )}
        </div>
        {qr && (
          <a href={qr} download={qrFileName(slug)} className={`${btn} bg-white text-stone-900 ring-1 ring-stone-300`}>
            Download QR code (PNG)
          </a>
        )}
      </div>
    </div>
  );
}
