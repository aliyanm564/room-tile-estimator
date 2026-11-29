/** A valid quote submission body (both walls measured, no photos), with overrides. */
export const validSubmission = (over: Record<string, unknown> = {}) => ({
  submissionId: "5e1b2c3d-4e5f-4a6b-8c7d-8e9f0a1b2c3d",
  customer: { name: "Pat Customer", email: "pat@example.com", phone: "" },
  message: "",
  productId: "1a000000-0000-4000-8000-000000000001",
  rooms: [{ name: "Bedroom", walls: { longerFt: 12, shorterFt: 10 }, analysis: null, photoCount: 0 }],
  photoConsent: false,
  website: "",
  ...over,
});
