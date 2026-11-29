import { describe, expect, it } from "vitest";
import { firstIssueMessage, isHoneypotTripped, ProductRowSchema, QuoteSubmissionSchema } from "@/lib/quote/schema";
import { productRow } from "../helpers/fake-repo";
import { validSubmission } from "../helpers/submission";

describe("quote submission schema", () => {
  it("accepts a valid submission; blank optional fields become null", () => {
    const r = QuoteSubmissionSchema.parse(validSubmission());
    expect(r.customer.phone).toBeNull();
    expect(r.message).toBeNull();
    expect(r.rooms[0].areaEdits).toEqual({ ai: {}, manualClosets: [] });
  });

  it("needs at least one contact method", () => {
    const r = QuoteSubmissionSchema.safeParse(validSubmission({ customer: { name: "Pat", email: "", phone: "" } }));
    expect(r.success).toBe(false);
    expect(firstIssueMessage(r.error!)).toBe("Please enter an email address or a phone number so the company can reach you.");
    expect(QuoteSubmissionSchema.safeParse(validSubmission({ customer: { name: "Pat", phone: "(416) 555-0199" } })).success).toBe(true);
  });

  it("rejects bad email and phone with plain messages", () => {
    const badEmail = QuoteSubmissionSchema.safeParse(validSubmission({ customer: { name: "Pat", email: "not-an-email" } }));
    expect(firstIssueMessage(badEmail.error!)).toBe("Please check your email address.");
    const badPhone = QuoteSubmissionSchema.safeParse(validSubmission({ customer: { name: "Pat", phone: "call me" } }));
    expect(firstIssueMessage(badPhone.error!)).toBe("Please check your phone number.");
  });

  it("photos require consent", () => {
    const rooms = [{ name: "Bedroom", walls: { longerFt: null, shorterFt: null }, analysis: null, photoCount: 2 }];
    const r = QuoteSubmissionSchema.safeParse(validSubmission({ rooms, photoConsent: false }));
    expect(firstIssueMessage(r.error!)).toMatch(/agree to share your photos/);
    expect(QuoteSubmissionSchema.safeParse(validSubmission({ rooms, photoConsent: true })).success).toBe(true);
  });

  it("limits: rooms 1–30, photos ≤ 6 per room, walls positive", () => {
    expect(QuoteSubmissionSchema.safeParse(validSubmission({ rooms: [] })).success).toBe(false);
    const room = validSubmission().rooms[0];
    expect(QuoteSubmissionSchema.safeParse(validSubmission({ rooms: Array(31).fill(room) })).success).toBe(false);
    expect(QuoteSubmissionSchema.safeParse(validSubmission({ rooms: [{ ...room, photoCount: 7 }], photoConsent: true })).success).toBe(false);
    expect(QuoteSubmissionSchema.safeParse(validSubmission({ rooms: [{ ...room, walls: { longerFt: -3, shorterFt: 10 } }] })).success).toBe(false);
  });

  it("honeypot: only a filled-in hidden field trips it", () => {
    expect(isHoneypotTripped(validSubmission())).toBe(false);
    expect(isHoneypotTripped(validSubmission({ website: "   " }))).toBe(false);
    expect(isHoneypotTripped(validSubmission({ website: "http://spam.example" }))).toBe(true);
    expect(isHoneypotTripped(null)).toBe(false);
  });
});

describe("product row schema", () => {
  it("prices must be positive; install and box size may be null", () => {
    expect(ProductRowSchema.safeParse(productRow()).success).toBe(true);
    expect(ProductRowSchema.safeParse(productRow({ install_price_per_sqft: null, sqft_per_box: null })).success).toBe(true);
    expect(ProductRowSchema.safeParse(productRow({ material_price_per_sqft: 0 })).success).toBe(false);
    expect(ProductRowSchema.safeParse(productRow({ install_price_per_sqft: -1 })).success).toBe(false);
    expect(ProductRowSchema.safeParse(productRow({ sqft_per_box: 0 })).success).toBe(false);
    expect(ProductRowSchema.safeParse({ ...productRow(), type: "marble" }).success).toBe(false);
  });
});
