/** The public customer page for a company. */
export const customerPath = (slug: string) => `/c/${slug}`;

/**
 * Absolute customer URL. NEXT_PUBLIC_SITE_URL (set at deployment) wins; otherwise the URL the
 * dashboard is being viewed on (fine for local demos and LAN testing).
 */
export function customerUrl(slug: string, requestOrigin: string, siteUrl = process.env.NEXT_PUBLIC_SITE_URL): string {
  const base = (siteUrl?.trim() || requestOrigin).replace(/\/$/, "");
  return `${base}${customerPath(slug)}`;
}
