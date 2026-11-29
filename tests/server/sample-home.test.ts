import { describe, expect, it } from "vitest";
import { emptyDraft, emptyRoom } from "@/lib/customer/draft";
import { inputsKey, quoteRooms, setRoomAnalysis } from "@/lib/customer/flow";
import { SAMPLE_HOME } from "@/lib/quote/sample-home";
import { handleSampleHome, type SampleHomeResponse } from "@/lib/server/handlers/sample-home";
import { handleSubmitQuote } from "@/lib/server/handlers/quotes";
import { verifyAnalysis } from "@/lib/server/signing";
import { demoCompanySlug } from "@/lib/supabase/env";
import { COMPANY_A, fakeDeps, PRODUCT_A, PRODUCT_B } from "../helpers/fake-repo";

async function loadSample(slug: string, deps: ReturnType<typeof fakeDeps>["deps"], demo = "acme-floors") {
  const res = await handleSampleHome(slug, deps, demo);
  return { status: res.status, body: (await res.json()) as SampleHomeResponse };
}

describe("sample home (demo company only)", () => {
  it("the demo company gets its sample rooms with analyses signed for it", async () => {
    const { deps } = fakeDeps();
    const { status, body } = await loadSample("acme-floors", deps);
    expect(status).toBe(200);
    expect(body.rooms.map((r) => r.name)).toEqual(SAMPLE_HOME.map((r) => r.name));
    for (const r of body.rooms) if (r.analysisToken) expect(verifyAnalysis(deps.env.signingSecret, COMPANY_A, r.analysisToken.json, r.analysisToken.signature)).toBe(true);
  });

  it("any other company: friendly 404, nothing signed", async () => {
    const { deps } = fakeDeps();
    const { status, body } = await loadSample("beta-floors", deps);
    expect(status).toBe(404);
    expect(JSON.stringify(body)).not.toMatch(/signature/);
  });

  it("DEMO_COMPANY_SLUG defaults to demo-flooring and ignores invalid values", () => {
    expect(demoCompanySlug({})).toBe("demo-flooring");
    expect(demoCompanySlug({ DEMO_COMPANY_SLUG: "acme-floors" })).toBe("acme-floors");
    expect(demoCompanySlug({ DEMO_COMPANY_SLUG: "Bad Slug!" })).toBe("demo-flooring");
  });

  it("a sample-home quote is accepted for the demo company and labelled as a sample", async () => {
    const { deps, state } = fakeDeps();
    const { body } = await loadSample("acme-floors", deps);
    const rooms = body.rooms.map((r, i) => {
      const room = { ...emptyRoom(`r${i}`, r.name), walls: r.walls };
      return r.analysisToken ? setRoomAnalysis(room, r.analysisToken.json, r.analysisToken.signature, inputsKey(room)) : room;
    });
    const submit = (slug: string, productId: string) =>
      handleSubmitQuote(
        new Request("http://x", { method: "POST", body: JSON.stringify({ submissionId: crypto.randomUUID(), customer: { name: "Demo", phone: "555-0100" }, productId, rooms: quoteRooms({ ...emptyDraft(), rooms }), photoConsent: false }) }),
        slug,
        deps,
      );
    const ok = await submit("acme-floors", PRODUCT_A);
    expect(ok.status).toBe(201);
    expect((await ok.json()).summary.isSample).toBe(true);
    expect(state.quotes[0].totals).toMatchObject({ sample: true });

    // The same signed rooms sent to another company are refused (signatures are per company).
    const other = await submit("beta-floors", PRODUCT_B);
    expect(other.status).toBe(400);
    expect((await other.json()).error.code).toBe("analysis_invalid");
  });
});
