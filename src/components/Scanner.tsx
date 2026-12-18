import { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

/** Camera ISBN scanner. iOS Safari lacks BarcodeDetector, so we use ZXing on the video stream. */
export default function Scanner({ onDetect }: { onDetect: (isbn: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string>();

  useEffect(() => {
    let controls: IScannerControls | undefined;
    let done = false;
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A]);
    const reader = new BrowserMultiFormatReader(hints);
    reader
      .decodeFromConstraints({ video: { facingMode: 'environment' } }, videoRef.current!, (result) => {
        if (!result || done) return;
        const text = result.getText();
        // Book barcodes are EAN-13 starting with 978/979 (Bookland).
        if (/^97[89]\d{10}$/.test(text)) {
          done = true;
          navigator.vibrate?.(40);
          controls?.stop();
          onDetect(text);
        }
      })
      .then((c) => {
        controls = c;
        if (done) c.stop();
      })
      .catch((e) => setError(e?.name === 'NotAllowedError' ? 'Camera permission was denied. Enable it in Settings → Safari → Camera.' : 'Camera unavailable on this device.'));
    return () => {
      done = true;
      controls?.stop();
    };
  }, [onDetect]);

  return (
    <div className="relative mx-4 overflow-hidden rounded-2xl bg-black">
      <video ref={videoRef} className="aspect-[4/3] w-full object-cover" muted playsInline />
      <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-white/80" />
      <p className="absolute inset-x-0 bottom-2 text-center text-xs text-white/90">Point at the barcode on the back cover</p>
      {error && <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-6 text-center text-sm text-white">{error}</div>}
    </div>
  );
}
