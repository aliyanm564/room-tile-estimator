import { describe, expect, it } from "vitest";
import { ASSET_MAX_BYTES, assetPath, assetTargetSize, checkAssetInput, checkAssetOutput, isOwnAssetPath } from "@/lib/dashboard/images";

describe("product image / logo limits", () => {
  it("resizes to at most 1200px on the long edge, never enlarges", () => {
    expect(assetTargetSize(4032, 3024)).toEqual({ width: 1200, height: 900, scaled: true });
    expect(assetTargetSize(3000, 6000)).toEqual({ width: 600, height: 1200, scaled: true });
    expect(assetTargetSize(800, 600)).toEqual({ width: 800, height: 600, scaled: false });
  });

  it("accepts JPEG/PNG/WebP inputs up to 20MB; rejects others with plain messages", () => {
    expect(checkAssetInput({ type: "image/jpeg", size: 5_000_000 })).toBeNull();
    expect(checkAssetInput({ type: "image/png", size: 1 })).toBeNull();
    expect(checkAssetInput({ type: "image/heic", size: 1 })).toBe("Use a JPEG, PNG or WebP image.");
    expect(checkAssetInput({ type: "image/gif", size: 1 })).toBe("Use a JPEG, PNG or WebP image.");
    expect(checkAssetInput({ type: "image/jpeg", size: 21 * 1024 * 1024 })).toMatch(/too large/);
  });

  it("output must be JPEG or WebP and at most 5MB (the bucket's limit)", () => {
    expect(checkAssetOutput({ type: "image/jpeg", size: ASSET_MAX_BYTES })).toBeNull();
    expect(checkAssetOutput({ type: "image/webp", size: 10 })).toBeNull();
    expect(checkAssetOutput({ type: "image/jpeg", size: ASSET_MAX_BYTES + 1 })).toMatch(/over 5MB/);
    expect(checkAssetOutput({ type: "image/png", size: 10 })).toMatch(/couldn't be converted/);
  });

  it("files go into the company's own folder; other companies' paths are refused", () => {
    expect(assetPath("c1", "product", "jpg", "abc")).toBe("c1/products/abc.jpg");
    expect(assetPath("c1", "logo", "webp", "abc")).toBe("c1/logo/abc.webp");
    expect(isOwnAssetPath("c1", "c1/products/abc.jpg")).toBe(true);
    expect(isOwnAssetPath("c1", "c2/products/abc.jpg")).toBe(false);
    expect(isOwnAssetPath("c1", "c1/../c2/x.jpg")).toBe(false);
  });
});
