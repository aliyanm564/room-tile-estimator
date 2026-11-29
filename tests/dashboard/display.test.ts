import { describe, expect, it } from "vitest";
import { formatPricePerSqft, photoStatusLabel, soldByLabel, telHref } from "@/lib/dashboard/display";
import { customerUrl } from "@/lib/dashboard/links";

describe("dashboard display", () => {
  it("price per sq ft: material, plus installation when set", () => {
    expect(formatPricePerSqft(4.49, null)).toBe("$4.49 / sq ft");
    expect(formatPricePerSqft(4.49, 6.5)).toBe("$4.49 / sq ft + $6.50 install");
    expect(formatPricePerSqft(12, 3)).toBe("$12.00 / sq ft + $3.00 install");
  });

  it("sold by the box or per sq ft", () => {
    expect(soldByLabel(20)).toBe("Sold by the box (20 sq ft)");
    expect(soldByLabel(23.4)).toBe("Sold by the box (23.4 sq ft)");
    expect(soldByLabel(null)).toBe("Sold by the sq ft");
  });

  it("photo status in plain words", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const q = (photos_status: "none" | "uploading" | "complete" | "incomplete", expected_photo_count: number, photos_delete_after: string | null = "2026-12-20T00:00:00Z") => ({ photos_status, expected_photo_count, photos_delete_after });
    expect(photoStatusLabel(q("none", 0, null), now)).toBe("No photos");
    expect(photoStatusLabel(q("complete", 3), now)).toBe("3 photos");
    expect(photoStatusLabel(q("complete", 1), now)).toBe("1 photo");
    expect(photoStatusLabel(q("incomplete", 3), now)).toBe("Some photos missing");
    expect(photoStatusLabel(q("uploading", 2), now)).toBe("Photos uploading");
    expect(photoStatusLabel(q("complete", 3, "2026-11-30T00:00:00Z"), now)).toBe("Photos deleted");
  });

  it("tap-to-call links keep only digits (and a leading +)", () => {
    expect(telHref("(555) 010-0177")).toBe("tel:5550100177");
    expect(telHref("+1 416 555 0199")).toBe("tel:+14165550199");
  });

  it("customer link: site URL wins, else the current origin", () => {
    expect(customerUrl("acme-floors", "http://192.168.1.5:3000", "")).toBe("http://192.168.1.5:3000/c/acme-floors");
    expect(customerUrl("acme-floors", "http://localhost:3000", "https://quotes.example.com/")).toBe("https://quotes.example.com/c/acme-floors");
  });
});
