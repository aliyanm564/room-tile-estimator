import { describe, expect, it } from "vitest";
import { clientIp, hashIp, signAnalysis, signUploadToken, verifyAnalysis, verifyUploadToken } from "@/lib/server/signing";

const S = "test-secret-0123456789abcdef0123456789";

describe("signatures", () => {
  it("analysis signatures bind the exact JSON text and the company", () => {
    const json = JSON.stringify({ sections: [{ lengthFt: { likely: 12 } }] });
    const sig = signAnalysis(S, "company-a", json);
    expect(verifyAnalysis(S, "company-a", json, sig)).toBe(true);
    expect(verifyAnalysis(S, "company-a", json.replace("12", "2"), sig)).toBe(false); // edited measurement
    expect(verifyAnalysis(S, "company-b", json, sig)).toBe(false); // another company
    expect(verifyAnalysis("another-secret-0123456789abcdef0123", "company-a", json, sig)).toBe(false);
    expect(verifyAnalysis(S, "company-a", json, "short")).toBe(false);
  });

  it("upload tokens: valid until expiry, bound to quote and company", () => {
    const exp = 1_000_000;
    const t = signUploadToken(S, "q1", "c1", exp);
    expect(verifyUploadToken(S, t, "q1", "c1", exp - 1)).toBe("ok");
    expect(verifyUploadToken(S, t, "q1", "c1", exp + 1)).toBe("expired");
    expect(verifyUploadToken(S, t, "q2", "c1", exp - 1)).toBe("invalid");
    expect(verifyUploadToken(S, t, "q1", "c2", exp - 1)).toBe("invalid");
    expect(verifyUploadToken(S, `${exp + 10_000}.${t.split(".")[1]}`, "q1", "c1", exp - 1)).toBe("invalid"); // extended expiry
    expect(verifyUploadToken(S, "garbage", "q1", "c1", 0)).toBe("invalid");
  });

  it("IPs are hashed (never stored raw) and read from x-forwarded-for", () => {
    expect(hashIp(S, "203.0.113.7")).not.toContain("203");
    expect(hashIp(S, "203.0.113.7")).toBe(hashIp(S, "203.0.113.7"));
    expect(hashIp(S, "203.0.113.7")).not.toBe(hashIp(S, "203.0.113.8"));
    expect(clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
