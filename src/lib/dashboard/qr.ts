// QR code of the customer link, for flyers and showroom signs.
import QRCode from "qrcode";

/** PNG data URL, black on white, with a quiet zone; "M" error correction survives light wear. */
export function qrPngDataUrl(text: string, size = 1024): Promise<string> {
  return QRCode.toDataURL(text, { type: "image/png", width: size, margin: 4, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } });
}

/** "customer-link-demo-flooring.png" */
export const qrFileName = (slug: string) => `customer-link-${slug}.png`;
