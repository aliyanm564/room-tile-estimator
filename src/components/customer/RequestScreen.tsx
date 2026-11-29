"use client";

import { useRef, useState } from "react";
import { emptyDraft, type Draft } from "@/lib/customer/draft";
import { quoteRooms } from "@/lib/customer/flow";
import { photoKey, type PhotoStore } from "@/lib/customer/photo-store";
import { offers } from "@/lib/customer/pricing";
import { EstimateApiError, requestJson, uploadRoomPhotos } from "@/lib/estimate/api-client";
import { uuidV4 } from "@/lib/id";
import type { PublicCatalog } from "@/lib/server/handlers/catalog";
import type { QuoteCreatedResponse } from "@/lib/server/handlers/quotes";
import { TextField, FormMessage } from "../dashboard/fields";
import { PrimaryButton } from "../common/ui";
import { navigate } from "./route";
import { formatAbout } from "./ResultsScreen";

type Field = "name" | "email" | "phone" | "consent";

export default function RequestScreen({
  slug,
  draft,
  catalog,
  update,
  photos,
  refreshCatalog,
  onDone,
  onProductUnavailable,
}: {
  slug: string;
  draft: Draft;
  catalog: PublicCatalog;
  update: (f: (d: Draft) => Draft) => Draft;
  photos: () => PhotoStore;
  refreshCatalog: () => Promise<void>;
  onDone: () => Promise<void>;
  onProductUnavailable: (message: string) => void;
}) {
  const [values, setValues] = useState({ name: "", email: "", phone: "", message: "", website: "" });
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [stage, setStage] = useState<"form" | "sending" | "uploading">("form");
  const [uploadPct, setUploadPct] = useState(0);
  // Synchronous guard: two taps in the same frame both see stage === "form" before React re-renders.
  const inFlight = useRef(false);

  const product = catalog.products.find((p) => p.id === draft.productId);
  const offer = product ? offers(draft, [product], catalog.company.wastePct)?.[0] : undefined;
  const hasPhotos = draft.rooms.some((r) => r.photos.length > 0);
  const companyName = catalog.company.name;

  if (!product || !offer) {
    return (
      <div className="flex flex-col gap-4">
        <FormMessage tone="error">Please choose a flooring option first.</FormMessage>
        <PrimaryButton onClick={() => navigate({ name: "results" })}>Choose flooring</PrimaryButton>
      </div>
    );
  }

  const set = (k: keyof typeof values, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  function validate(): boolean {
    const e: Partial<Record<Field, string>> = {};
    if (!values.name.trim()) e.name = "Please enter your name.";
    const email = values.email.trim();
    const phone = values.phone.trim();
    if (!email && !phone) e.email = "Enter an email address or a phone number.";
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) e.email = "Please check your email address.";
    if (phone && (phone.replace(/\D/g, "").length < 7 || !/^[\d\s()+.\-x]+$/i.test(phone))) e.phone = "Please check your phone number.";
    if (hasPhotos && !consent) e.consent = "Please agree so the company can see your photos.";
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (inFlight.current || stage !== "form" || !validate()) return; // double taps: one submission at a time
    inFlight.current = true;
    setMessage(null);
    setStage("sending");
    // One id per draft, taken from the store's LATEST draft: a retry (or a racing tap) reuses it, and
    // the server returns the same quote instead of creating a second one.
    const submissionId = update((d) => (d.submissionId ? d : { ...d, submissionId: uuidV4() })).submissionId!;
    const shownTotal = offer!.totals.totalCost.likely;
    let created: QuoteCreatedResponse;
    try {
      created = await requestJson<QuoteCreatedResponse>(`/api/c/${encodeURIComponent(slug)}/quotes`, {
        method: "POST",
        body: {
          submissionId,
          customer: { name: values.name, email: values.email, phone: values.phone },
          message: values.message,
          productId: product!.id,
          rooms: quoteRooms(draft),
          photoConsent: hasPhotos && consent,
          website: values.website,
        },
      });
    } catch (e) {
      setStage("form");
      inFlight.current = false;
      if (e instanceof EstimateApiError && e.code === "product_unavailable") {
        await refreshCatalog();
        update((d) => ({ ...d, productId: null }));
        onProductUnavailable("That flooring is no longer available. Please choose another one.");
        navigate({ name: "results" }, { replace: true });
        return;
      }
      setMessage(e instanceof EstimateApiError ? e.message : "Your request couldn't be sent. Please try again.");
      return;
    }

    // Photos: one room per request, each retried once. A failure never blocks the confirmation.
    let notUploaded = 0;
    if (created.uploadToken && created.roomsAwaitingPhotos.length) {
      setStage("uploading");
      const rooms = await Promise.all(
        created.roomsAwaitingPhotos.map(async (roomIndex) => {
          const room = draft.rooms[roomIndex];
          const files = [];
          for (const p of room?.photos ?? []) {
            const blob = await photos().get(photoKey(slug, p.id)).catch(() => null);
            if (blob) files.push({ blob, name: p.name });
          }
          return { roomIndex, files, expected: room?.photos.length ?? 0 };
        }),
      );
      const total = rooms.reduce((n, r) => n + r.files.reduce((m, f) => m + f.blob.size, 0), 0) || 1;
      let done = 0;
      for (const r of rooms) {
        const size = r.files.reduce((m, f) => m + f.blob.size, 0);
        if (r.files.length !== r.expected || r.files.length === 0) {
          notUploaded += r.expected;
          done += size;
          continue;
        }
        let ok = false;
        for (let attempt = 0; attempt < 2 && !ok; attempt++) {
          try {
            await uploadRoomPhotos(slug, created.quoteId, created.uploadToken, r.roomIndex, r.files, { onUploadProgress: (f) => setUploadPct(Math.round(((done + f * size) / total) * 100)) });
            ok = true;
          } catch {
            /* retry once */
          }
        }
        if (!ok) notUploaded += r.expected;
        done += size;
        setUploadPct(Math.round((done / total) * 100));
      }
    }

    update((d) => ({ ...emptyDraft(), units: d.units, confirmation: { quoteId: created.quoteId, summary: created.summary, shownTotal, photosNotUploaded: notUploaded } }));
    await onDone();
    navigate({ name: "done" }, { replace: true });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <a href="#/results" className="-ml-2 inline-flex min-h-11 items-center self-start rounded-lg px-2 text-base font-medium text-stone-700">
        ← Flooring
      </a>
      <h1 className="text-2xl font-bold">Request a quote</h1>
      <p className="rounded-xl bg-stone-50 p-3 text-base ring-1 ring-stone-200">
        <strong>{product.name}</strong>
        <span className="block text-sm text-stone-600">
          {draft.rooms.length} room{draft.rooms.length === 1 ? "" : "s"} · {formatAbout(offer.totals.totalCost.likely)}
        </span>
      </p>
      <TextField label="Name" name="name" autoComplete="name" value={values.name} error={errors.name} onChange={(e) => set("name", e.target.value)} />
      <TextField label="Email" name="email" type="email" inputMode="email" autoComplete="email" value={values.email} error={errors.email} onChange={(e) => set("email", e.target.value)} />
      <TextField label="Phone" name="phone" type="tel" inputMode="tel" autoComplete="tel" value={values.phone} error={errors.phone} onChange={(e) => set("phone", e.target.value)} />
      <div className="flex flex-col gap-1">
        <label htmlFor="f-message" className="text-base font-semibold">
          Message <span className="font-normal text-stone-600">(optional)</span>
        </label>
        <textarea id="f-message" name="message" rows={3} maxLength={2000} value={values.message} onChange={(e) => set("message", e.target.value)} className="rounded-xl bg-white p-3 text-base ring-1 ring-stone-300" />
      </div>
      {/* Honeypot: hidden from people, filled in by bots. */}
      <div aria-hidden="true" className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden">
        <label>
          Website
          <input name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={(e) => set("website", e.target.value)} />
        </label>
      </div>
      {hasPhotos && (
        <div>
          <label className="flex min-h-11 cursor-pointer items-start gap-3">
            <input type="checkbox" name="consent" checked={consent} onChange={(e) => (setConsent(e.target.checked), setErrors((x) => ({ ...x, consent: undefined })))} className="mt-1 h-5 w-5 shrink-0" />
            <span className="text-base">My photos will be shared with {companyName} and deleted after 30 days.</span>
          </label>
          {errors.consent && <p className="text-sm text-red-800">{errors.consent}</p>}
        </div>
      )}
      {message && <FormMessage tone="error">{message}</FormMessage>}
      {stage === "uploading" && (
        <div role="status" aria-live="polite" className="flex flex-col gap-1">
          <p className="text-sm font-semibold" data-testid="upload-progress">
            Sending photos… {uploadPct}%
          </p>
          <div className="h-2 overflow-hidden rounded-full bg-stone-200">
            <div className="h-full bg-[var(--brand)] transition-all" style={{ width: `${uploadPct}%` }} />
          </div>
        </div>
      )}
      <PrimaryButton type="submit" disabled={stage !== "form"}>
        {stage === "sending" ? "Sending…" : stage === "uploading" ? "Sending photos…" : "Send request"}
      </PrimaryButton>
    </form>
  );
}
