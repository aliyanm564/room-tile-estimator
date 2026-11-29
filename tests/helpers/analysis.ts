import type { RoomAnalysis } from "@/lib/ai/schema";
import { r, sec, validOutput } from "./images";

/** A usable analysis: main room likely 12 × 10 (range 11–13 × 9–11), no closets. */
export function sampleAnalysis(): RoomAnalysis {
  return {
    ...validOutput({ sections: [sec(r(11, 12, 13), r(9, 10, 11))] }),
    issues: [],
    photos: [],
    meta: {
      model: "claude-sonnet-5-5",
      promptId: "v3",
      promptVersion: "test",
      knownMeasurement: null,
      inputTokens: 1,
      outputTokens: 1,
      estimatedCostUsd: 0.01,
      durationMs: 1,
      attempts: 1,
    },
  };
}
