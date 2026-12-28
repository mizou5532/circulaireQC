"use client";

/** Lit le code-barres d'une vraie carte avec la caméra. L'image ne quitte jamais l'appareil. */
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { cardFromScan, type CardFormat } from "@/lib/wallet-card";

type Found = { rawValue?: string; format?: string };
type Detector = { detect: (el: HTMLVideoElement) => Promise<Found[]> };

/**
 * Le lecteur du navigateur quand il existe (Chrome sur Android et Mac) ; sinon, dont Safari sur iPhone,
 * celui du scanneur de produits, hébergé avec le site.
 */
async function openDetector(): Promise<Detector | null> {
  const Native = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }).BarcodeDetector;
  if (Native) {
    try {
      return new Native({ formats: ["code_128", "ean_13", "ean_8", "upc_a", "code_39", "qr_code"] });
    } catch {
      // Un format non reconnu : on passe à l'autre lecteur.
    }
  }
  const zxing = await import("@/lib/barcode-scanner-engine").then((m) => m.ensureZxingReader()).catch(() => null);
  if (!zxing) return null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  return {
    detect: async (video) => {
      if (!video.videoWidth || video.readyState < 2) return [];
      const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const hits = await zxing.readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
        formats: ["Code128", "EAN13", "EAN8", "UPCA", "Code39", "QRCode"],
        tryHarder: true,
        tryRotate: true,
        maxNumberOfSymbols: 1,
      });
      return hits.filter((h) => h.isValid !== false).map((h) => ({ rawValue: h.text, format: h.format }));
    },
  };
}

export interface CardCamera {
  active: boolean;
  error: string | null;
  start: () => Promise<void>;
  stop: () => void;
}

export function useCardCamera(onFound: (number: string, format: CardFormat) => void): [RefObject<HTMLVideoElement | null>, CardCamera] {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  /** Change à chaque départ et arrêt : une permission accordée trop tard n'allume pas la caméra pour rien. */
  const runRef = useRef(0);
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    runRef.current += 1;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setActive(false);
  }, []);

  const start = useCallback(async () => {
    setError(null);
    const run = ++runRef.current;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Pas de caméra sur cet appareil. Écris le numéro ci-dessous.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (run !== runRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setActive(true);
    } catch {
      if (run !== runRef.current) return;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setError("La caméra n’est pas disponible, ou la permission a été refusée. Écris le numéro ci-dessous.");
    }
  }, []);

  // Une image analysée environ trois fois par seconde, jusqu'au premier code lisible.
  useEffect(() => {
    if (!active) return;
    let running = true;
    let detector: Detector | null = null;
    const tick = async () => {
      if (!running) return;
      detector ??= await openDetector();
      if (!running || !videoRef.current) return;
      if (!detector) {
        setError("Cet appareil ne peut pas lire le code-barres. Écris le numéro ci-dessous.");
        stop();
        return;
      }
      try {
        const card = (await detector.detect(videoRef.current)).map((h) => cardFromScan(h.rawValue, h.format)).find(Boolean);
        if (running && card) {
          onFound(card.number, card.format);
          stop();
          return;
        }
      } catch {
        // Une image illisible : on essaie la suivante.
      }
      if (running) setTimeout(tick, 320);
    };
    const timer = setTimeout(tick, 350);
    return () => {
      running = false;
      clearTimeout(timer);
    };
  }, [active, onFound, stop]);

  useEffect(
    () => () => {
      runRef.current += 1;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    },
    []
  );

  return [videoRef, { active, error, start, stop }];
}
