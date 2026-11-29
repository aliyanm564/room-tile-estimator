// Parsing of the multipart analysis upload, shared by /api/estimate and /api/c/[slug]/analyze:
//   images            1–6 files (JPEG, PNG, WebP, HEIC/HEIF)
//   roomName          optional text
//   knownMeasurement  optional JSON: {"valueFt": 14, "which": "longest" | "shortest" | "unknown"}
//   lensHints         optional JSON array, one per image: {"focalLength35mm": 13, "lensModel": "…"} | null
import * as z from "zod/v4";
import { UserFacingError } from "@/lib/errors";
import { checkImageLimits, type InputImage } from "@/lib/images/preprocess";
import type { KnownMeasurement } from "@/lib/ai/schema";

const KnownMeasurementSchema = z.object({
  valueFt: z.number().positive().max(500),
  which: z.enum(["longest", "shortest", "unknown"]),
});

/** Optional per-photo lens info read by the browser before shrinking (aligned with `images`). */
const LensHintsSchema = z.array(
  z
    .object({
      focalLength35mm: z.number().positive().max(2000).nullable(),
      lensModel: z.string().max(200).nullable(),
    })
    .nullable(),
);

function parseLensHints(value: FormDataEntryValue | null, count: number) {
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const r = LensHintsSchema.safeParse(JSON.parse(value));
    // Hints are optional extras: if they don't line up with the photos, ignore them rather than fail.
    return r.success && r.data.length === count ? r.data : [];
  } catch {
    return [];
  }
}

function parseKnownMeasurement(value: FormDataEntryValue | null): KnownMeasurement | undefined {
  if (value === null || (typeof value === "string" && value.trim() === "")) return undefined;
  let parsed: unknown;
  try {
    parsed = typeof value === "string" ? JSON.parse(value) : undefined;
  } catch {
    parsed = undefined;
  }
  const result = KnownMeasurementSchema.safeParse(parsed);
  if (!result.success) {
    throw new UserFacingError(
      "invalid_known_measurement",
      'The known measurement must look like {"valueFt": 14, "which": "longest"}, with a length in feet ' +
        'and "longest", "shortest" or "unknown".',
      400,
    );
  }
  return result.data;
}

export async function readForm(request: Request): Promise<FormData> {
  try {
    return await request.formData();
  } catch {
    throw new UserFacingError("invalid_request", "Send the photos as a form upload (multipart/form-data).", 400);
  }
}

export interface AnalysisFormInput {
  inputs: InputImage[];
  roomName: string | undefined;
  knownMeasurement: KnownMeasurement | undefined;
}

export async function parseAnalysisForm(form: FormData): Promise<AnalysisFormInput> {
  const files = form.getAll("images").filter((v): v is File => v instanceof File);
  // Count + size checks BEFORE reading any file into memory.
  checkImageLimits(files.map((f) => ({ name: f.name || "photo", size: f.size })));

  const roomNameRaw = form.get("roomName");
  const roomName = typeof roomNameRaw === "string" ? roomNameRaw.trim().slice(0, 100) : undefined;
  const knownMeasurement = parseKnownMeasurement(form.get("knownMeasurement"));

  const hints = parseLensHints(form.get("lensHints"), files.length);
  const inputs: InputImage[] = await Promise.all(
    files.map(async (f, i) => ({ name: f.name || "photo", bytes: new Uint8Array(await f.arrayBuffer()), lensHint: hints[i] ?? null })),
  );
  return { inputs, roomName: roomName || undefined, knownMeasurement };
}
