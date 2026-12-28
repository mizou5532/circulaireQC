import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { UserProfileState } from "@/lib/types";

/** Adresse à ouvrir sur un autre appareil pour y retrouver ce profil. */
export const syncLink = (code: string) =>
  `${typeof window === "undefined" ? "" : window.location.origin}/?sync=${encodeURIComponent(code)}`;

/** Code QR du lien de synchro ; `null` tant qu'il n'est pas dessiné. */
export function useSyncQr(syncCode: string, active: boolean, ink = "#114B3C"): string | null {
  const [qr, setQr] = useState<{ code: string; url: string } | null>(null);
  useEffect(() => {
    if (!active || !syncCode) return;
    let cancelled = false;
    QRCode.toDataURL(syncLink(syncCode), { width: 180, margin: 1, color: { dark: ink, light: "#FFFFFF" } })
      .then((url) => {
        if (!cancelled) setQr({ code: syncCode, url });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [active, syncCode, ink]);
  return qr?.code === syncCode ? qr.url : null;
}

export interface RegularPriceStats {
  totalRegularSnapshots: number;
  distinctProducts: number;
  distinctMerchants: number;
  lastObservedAt: string | null;
}

/** Prix réguliers relevés en magasin ; `null` tant que le serveur n'a pas répondu. */
export function useRegularPriceStats(active: boolean): RegularPriceStats | null {
  const [stats, setStats] = useState<RegularPriceStats | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    fetch("/api/regular-prices")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: Partial<RegularPriceStats> | null) => {
        if (cancelled || typeof data?.totalRegularSnapshots !== "number") return;
        setStats({
          totalRegularSnapshots: data.totalRegularSnapshots,
          distinctProducts: data.distinctProducts ?? 0,
          distinctMerchants: data.distinctMerchants ?? 0,
          lastObservedAt: data.lastObservedAt ?? null,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [active]);
  return stats;
}

/** Enregistre une copie complète du profil sur l'appareil. */
export function downloadBackup(profile: UserProfileState) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `circulaireqc-sauvegarde-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}
