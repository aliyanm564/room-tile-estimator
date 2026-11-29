// Product images and logos: resized in the browser to ≤ 1200px, re-encoded (JPEG, or WebP to keep
// transparency for PNG logos), max 5MB, uploaded with the user's own session into the company's
// folder of the public bucket. Each upload gets a new random file name, so a replaced image is never
// served stale from a cache; the old file is deleted once the new one is saved.
import { targetSize } from "@/lib/images/shrink-client";

export const ASSET_MAX_EDGE_PX = 1200;
export const ASSET_MAX_BYTES = 5 * 1024 * 1024;
/** Inputs we accept before resizing (phones produce big files; HEIC can't be decoded in most browsers). */
export const ASSET_INPUT_MAX_BYTES = 20 * 1024 * 1024;
export const ASSET_INPUT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type AssetKind = "product" | "logo";

export function checkAssetInput(file: { type: string; size: number }): string | null {
  if (!(ASSET_INPUT_TYPES as readonly string[]).includes(file.type)) return "Use a JPEG, PNG or WebP image.";
  if (file.size > ASSET_INPUT_MAX_BYTES) return "That image is too large (over 20MB). Choose a smaller one.";
  return null;
}

export function checkAssetOutput(blob: { type: string; size: number }): string | null {
  if (blob.type !== "image/jpeg" && blob.type !== "image/webp") return "The image couldn't be converted. Try a JPEG or PNG.";
  if (blob.size > ASSET_MAX_BYTES) return "The image is still over 5MB after resizing. Try a simpler image.";
  return null;
}

/** Size to draw at: fit inside 1200 × 1200, never enlarge. */
export const assetTargetSize = (width: number, height: number) => targetSize(width, height, ASSET_MAX_EDGE_PX);

/** `<companyId>/products/<random>.jpg` or `<companyId>/logo/<random>.webp`. */
export function assetPath(companyId: string, kind: AssetKind, ext: "jpg" | "webp", random: string): string {
  return `${companyId}/${kind === "product" ? "products" : "logo"}/${random}.${ext}`;
}

/** A path belongs to this company's folder (never delete or reference another company's files). */
export const isOwnAssetPath = (companyId: string, path: string) => path.startsWith(`${companyId}/`) && !path.includes("..");

/** Browser only: decode, resize, re-encode. Logos keep transparency (WebP); photos become JPEG. */
export async function prepareAsset(file: File, kind: AssetKind): Promise<{ blob: Blob; ext: "jpg" | "webp" } | { error: string }> {
  const inputError = checkAssetInput(file);
  if (inputError) return { error: inputError };
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = assetTargetSize(img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { error: "This browser couldn't process the image." };
    const keepAlpha = kind === "logo" && file.type !== "image/jpeg";
    if (!keepAlpha) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.drawImage(img, 0, 0, size.width, size.height);
    const type = keepAlpha ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.85));
    if (!blob) return { error: "The image couldn't be converted. Try a JPEG or PNG." };
    const outputError = checkAssetOutput(blob);
    if (outputError) return { error: outputError };
    return { blob, ext: type === "image/webp" ? "webp" : "jpg" };
  } catch {
    return { error: "That image couldn't be opened. Try a JPEG or PNG." };
  } finally {
    URL.revokeObjectURL(url);
  }
}
