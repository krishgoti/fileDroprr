import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export default function QrCode({ value, size = 196 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!value) { setDataUrl(''); return undefined; }
    QRCode.toDataURL(value, { width: size * 2, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#050B18', light: '#FFFFFF' } })
      .then((url) => { if (active) { setDataUrl(url); setError(false); } })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [value, size]);

  if (error) return <div style={{ width: size, height: size }} className="flex items-center justify-center rounded-xl neo-elevated text-xs neo-subtle text-center p-4">QR unavailable. Use the 6-character pairing code.</div>;
  if (!dataUrl) return <div style={{ width: size, height: size }} className="rounded-xl neo-elevated animate-pulse" aria-label="Generating QR code" />;
  return <div className="p-2.5 bg-white rounded-xl inline-flex items-center justify-center shadow-sm"><img src={dataUrl} alt="QR code to pair with this transfer session" width={size} height={size} className="block rounded-md" /></div>;
}
