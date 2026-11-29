import jsQR from "jsqr";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { qrFileName, qrPngDataUrl } from "@/lib/dashboard/qr";

describe("customer link QR code", () => {
  it("is a PNG that scans back to the exact link", async () => {
    const url = "https://quotes.example.com/c/demo-flooring";
    const dataUrl = await qrPngDataUrl(url);
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    const png = Buffer.from(dataUrl.split(",")[1], "base64");
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(1024); // big enough to print
    const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
    expect(decoded?.data).toBe(url);
  });

  it("download file name", () => {
    expect(qrFileName("demo-flooring")).toBe("customer-link-demo-flooring.png");
  });
});
