import { buildOrderStatusUrl } from '../public-menu-urls.js';
import { qrCodeToDataUrl } from '../qr-code-data-url.js';
import { QR_PREVIEW_PX } from '../qr-code-sizes.js';

/**
 * QR for a receipt, or null when this order gets none. A failed QR must never stop the receipt
 * from printing, so errors also give null.
 */
export async function orderStatusQrDataUrl(
  publicToken: string | null,
  enabled: boolean,
): Promise<string | null> {
  if (!enabled || publicToken === null) {
    return null;
  }
  try {
    return await qrCodeToDataUrl(buildOrderStatusUrl(publicToken), QR_PREVIEW_PX);
  } catch (error: unknown) {
    console.error('Could not draw the order status QR code', error);
    return null;
  }
}
