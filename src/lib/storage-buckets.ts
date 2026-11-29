// Storage bucket names (safe to import anywhere).
export const QUOTE_PHOTOS_BUCKET = "quote-photos";
export const PUBLIC_ASSETS_BUCKET = "public-assets";

/** Public URL of a file in the public-assets bucket (no request needed). */
export function publicAssetUrl(supabaseUrl: string, path: string | null): string | null {
  if (!path) return null;
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/${PUBLIC_ASSETS_BUCKET}/${encoded}`;
}
