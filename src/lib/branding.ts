// App branding (config/branding.json), validated with Zod at load; bad config throws a clear error.
// Used for the app name ("Powered by …" on customer pages), the home page and the default accent colour.
import * as z from "zod/v4";
import brandingJson from "../../config/branding.json";

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Per-client branding (config/branding.json). Rebrand by editing that file; no code changes. */
export const BrandingSchema = z
  .object({
    appName: z.string().trim().min(1).max(60),
    tagline: z.string().max(120).optional(),
    /** Hex colour for buttons and accents, e.g. "#1d4ed8". Text on it is black or white automatically. */
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex colour like "#1d4ed8"'),
    /** Path to an image in public/, e.g. "/logo.svg", or null for no logo. */
    logoPath: z
      .string()
      .regex(/^\/[\w./-]+\.(svg|png|jpe?g|webp)$/i, 'must be a path in public/ like "/logo.svg"')
      .nullable(),
  })
  .strict();

export type Branding = z.infer<typeof BrandingSchema>;

/** Black or white text, whichever reads better on the brand colour (WCAG relative luminance). */
export function brandTextColor(hex: string): "#000000" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.179 ? "#000000" : "#ffffff";
}

export function parseBranding(data: unknown): Branding {
  const result = BrandingSchema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`).join("\n");
    throw new ConfigError(`Invalid config/branding.json:\n${issues}`);
  }
  return result.data;
}

let cached: Branding | null = null;

export function loadBranding(): Branding {
  cached ??= parseBranding(brandingJson);
  return cached;
}
