/**
 * QR payload for a WireGuard configuration. The mobile apps scan the whole
 * `.conf` text, so the code encodes exactly what the download contains.
 */
import QRCode from 'qrcode';

export async function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, { margin: 1, width: 320, errorCorrectionLevel: 'M' });
}
