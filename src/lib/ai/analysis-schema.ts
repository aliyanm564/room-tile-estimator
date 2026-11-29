// Structural Zod schema for a stored / submitted RoomAnalysis (the merge handles odd numbers safely).
import * as z from "zod/v4";
import { ISSUE_CODES, SECTION_LABELS } from "./schema";

const num = z.number().refine(Number.isFinite, "must be a number");
const range = z.object({ low: num, likely: num, high: num });
const dims = { lengthFt: range, widthFt: range };

export const AnalysisSchema = z
  .object({
    usable: z.boolean(),
    issues: z.array(z.object({ code: z.enum(ISSUE_CODES), message: z.string(), photoIndex: num.nullable(), source: z.enum(["model", "app"]) })),
    roomType: z.string(),
    shape: z.enum(["rectangle", "l_shape", "irregular"]),
    sections: z.array(z.object({ label: z.enum(SECTION_LABELS), ...dims, knownMeasurementAppliedTo: z.enum(["length", "width"]).nullable() })),
    obstacles: z.array(z.object({ label: z.string(), ...dims })),
    scaleReferences: z.array(z.object({ object: z.string(), assumedSize: z.string(), photoIndex: num.nullable() })),
    confidence: z.enum(["low", "medium", "high"]),
    confidenceReason: z.string(),
    existingFloor: z.string(),
    notes: z.array(z.string()),
    photos: z.array(z.unknown()),
    meta: z
      .object({
        model: z.string(),
        promptId: z.string(),
        promptVersion: z.string(),
        knownMeasurement: z.object({ valueFt: num.positive(), which: z.enum(["longest", "shortest", "unknown"]) }).nullable(),
      })
      .loose(),
  })
  .loose();
