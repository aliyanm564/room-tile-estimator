import { SlugSchema, type CompanyRow, type ProductRow, type ProductType } from "@/lib/quote/schema";
import { publicAssetUrl } from "@/lib/storage-buckets";
export { publicAssetUrl };
import { companyNotFound, toErrorResponse } from "../http";
import type { ServerDeps } from "../deps";

export interface PublicProduct {
  id: string;
  name: string;
  type: ProductType;
  sizeLabel: string | null;
  sqftPerBox: number | null;
  materialPricePerSqft: number;
  installPricePerSqft: number | null;
  imageUrl: string | null;
}

export interface PublicCatalog {
  company: { slug: string; name: string; logoUrl: string | null; contactEmail: string | null; contactPhone: string | null; wastePct: number };
  products: PublicProduct[];
  currency: "CAD";
}

export function toPublicCatalog(company: CompanyRow, products: ProductRow[], supabaseUrl: string): PublicCatalog {
  return {
    company: {
      slug: company.slug,
      name: company.name,
      logoUrl: publicAssetUrl(supabaseUrl, company.logo_path),
      contactEmail: company.contact_email,
      contactPhone: company.contact_phone,
      wastePct: company.waste_pct,
    },
    products: products
      .filter((p) => p.active)
      .map((p) => ({
        id: p.id,
        name: p.name,
        type: p.type,
        sizeLabel: p.size_label,
        sqftPerBox: p.sqft_per_box,
        materialPricePerSqft: p.material_price_per_sqft,
        installPricePerSqft: p.install_price_per_sqft,
        imageUrl: publicAssetUrl(supabaseUrl, p.image_path),
      })),
    currency: "CAD",
  };
}

export async function handleCatalog(slugRaw: string, deps: ServerDeps): Promise<Response> {
  try {
    const slug = SlugSchema.safeParse(slugRaw);
    if (!slug.success) return companyNotFound();
    const company = await deps.repo.findActiveCompanyBySlug(slug.data);
    if (!company) return companyNotFound();
    const products = await deps.repo.listActiveProducts(company.id);
    return Response.json(toPublicCatalog(company, products, deps.env.url), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return toErrorResponse(e, "api/c/catalog");
  }
}
