"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  BarChart3,
  Check,
  Cloud,
  Copy,
  Database,
  Link2,
  Loader2,
  MapPin,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import type { AnalyticsViewStyle } from "@/lib/types";

interface SyncModalProps {
  open: boolean;
  syncCode: string;
  postalCode: string;
  priceMatchStore: string;
  analyticsViewStyle: AnalyticsViewStyle;
  dbStats: {
    totalSnapshots: number;
    distinctMerchants: number;
    distinctWeeks: number;
    lastObservedAt: string | null;
    backend?: "supabase" | "sqlite";
  };
  familySyncEnabled: boolean;
  onToggleFamilySync: () => void;
  onClose: () => void;
  onChangePostalCode: (postalCode: string) => void;
  onChangePriceMatchStore: (store: string) => void;
  onChangeAnalyticsViewStyle: (style: AnalyticsViewStyle) => void;
  onLinkSyncCode: (code: string) => Promise<{ ok: boolean; message: string }>;
  onRunBatchSync: () => Promise<{
    ok: boolean;
    message: string;
  }>;
}

const QC_PRESETS = [
  { label: "Montréal", code: "H2X1Y4" },
  { label: "Québec", code: "G1R4P5" },
  { label: "Laval", code: "H7T2Z7" },
  { label: "Longueuil", code: "J4K2T4" },
  { label: "Sherbrooke", code: "J1H1R4" },
  { label: "Gatineau", code: "J8X3X5" },
  { label: "Trois-Rivières", code: "G9A5E1" },
  { label: "Saguenay", code: "G7H5A9" },
];

const ANALYTICS_STYLES: Array<{
  id: AnalyticsViewStyle;
  title: string;
  badge: string;
  desc: string;
}> = [
  {
    id: "essentiel",
    title: "Essentiel",
    badge: "Note /10",
    desc: "Ultra-simple style Glouton : note sur 10, jauge de prix et verdict instantané.",
  },
  {
    id: "courbe",
    title: "Courbe classique",
    badge: "Équilibré",
    desc: "Graphique lissé, score /100, plus bas, médiane et prix régulier.",
  },
  {
    id: "expert",
    title: "Expert Keepa",
    badge: "Détaillé",
    desc: "Courbe en escalier, tableau des relevés vérifiés et filtre anti-aberrations.",
  },
];

export function SyncModal({
  open,
  syncCode,
  postalCode,
  priceMatchStore,
  analyticsViewStyle,
  dbStats,
  familySyncEnabled,
  onToggleFamilySync,
  onClose,
  onChangePostalCode,
  onChangePriceMatchStore,
  onChangeAnalyticsViewStyle,
  onLinkSyncCode,
  onRunBatchSync,
}: SyncModalProps) {
  const [postalInput, setPostalInput] = useState(postalCode);
  const [linkInput, setLinkInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [linkStatus, setLinkStatus] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [syncingFlyers, setSyncingFlyers] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !syncCode || typeof window === "undefined") return;
    let cancelled = false;
    const syncUrl = `${window.location.origin}/?sync=${encodeURIComponent(syncCode)}`;
    QRCode.toDataURL(syncUrl, {
      width: 180,
      margin: 1,
      color: { dark: "#114B3C", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, syncCode]);

  if (!open) return null;

  const syncUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?sync=${encodeURIComponent(syncCode)}`
      : `/?sync=${encodeURIComponent(syncCode)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E5DFD3] bg-white px-5 py-4">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-[#114B3C]" />
            <h2 className="font-extrabold text-base text-[#181C1A]">
              Réglages, Synchro Téléphone & Base d&apos;historique
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Desktop <-> Phone Cloud Sync + QR Code */}
          <div className="qc-card p-4 space-y-3">
            <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
              <Smartphone className="h-4 w-4 text-[#114B3C]" />
              Synchroniser ton ordinateur et ton téléphone
            </div>
            <p className="text-xs text-[#535C57] leading-relaxed">
              Prépare ta liste d&apos;achats sur ordinateur, puis <strong>scanne le code QR</strong>{" "}
              avec ton téléphone (ou entre le code) pour ouvrir ta liste directement en mode{" "}
              <strong>En magasin</strong>.
            </p>

            <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl bg-[#F3FAF7] border border-[#B6DDD0] p-3.5">
              {qrDataUrl ? (
                <div className="shrink-0 rounded-xl bg-white p-2 border border-[#D4EAE2] shadow-xs">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={qrDataUrl}
                    alt={`QR code de synchro ${syncCode}`}
                    className="h-28 w-28"
                  />
                </div>
              ) : (
                <div className="h-28 w-28 shrink-0 rounded-xl bg-white border border-[#D4EAE2] flex items-center justify-center">
                  <QrCode className="h-8 w-8 text-[#114B3C]/40" />
                </div>
              )}

              <div className="flex-1 min-w-0 text-center sm:text-left space-y-2 w-full">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#114B3C]">
                    Ton code de synchro actif
                  </div>
                  <div className="font-mono text-xl font-extrabold text-[#114B3C] tracking-wider">
                    {syncCode}
                  </div>
                </div>

                <div className="flex flex-wrap justify-center sm:justify-start gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(syncCode);
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? "Code copié !" : "Copier le code"}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(syncUrl);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 1800);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#114B3C]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                  >
                    {copiedLink ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    {copiedLink ? "Lien copié !" : "Lien téléphone"}
                  </button>
                </div>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!linkInput.trim()) return;
                setLinking(true);
                setLinkStatus(null);
                const res = await onLinkSyncCode(linkInput.trim().toUpperCase());
                setLinkStatus(res.message);
                setLinking(false);
                if (res.ok) setLinkInput("");
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={linkInput}
                onChange={(e) => setLinkInput(e.target.value.toUpperCase())}
                placeholder="Charger un code existant (ex. QC-XXXX-XXXX)"
                className="flex-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 font-mono text-xs uppercase focus:border-[#114B3C] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={linking}
                className="rounded-xl border border-[#114B3C] px-3.5 py-2 text-xs font-bold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
              >
                {linking ? "…" : "Lier"}
              </button>
            </form>
            {linkStatus && <p className="text-xs font-semibold text-[#114B3C]">{linkStatus}</p>}
          </div>

          {/* Quebec Postal Code */}
          <div className="qc-card p-4 space-y-3">
            <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
              <MapPin className="h-4 w-4 text-[#114B3C]" />
              Code postal (région du Québec)
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onChangePostalCode(postalInput);
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={postalInput}
                onChange={(e) => setPostalInput(e.target.value.toUpperCase())}
                placeholder="H2X1Y4"
                maxLength={7}
                className="w-36 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 font-mono text-sm font-bold uppercase focus:border-[#114B3C] focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
              >
                Appliquer
              </button>
            </form>
            <div className="flex flex-wrap gap-1.5">
              {QC_PRESETS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => {
                    setPostalInput(p.code);
                    onChangePostalCode(p.code);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                    postalCode === p.code
                      ? "bg-[#114B3C] text-white"
                      : "bg-[#EFEAE0] text-[#535C57] hover:bg-[#E5DFD3]"
                  }`}
                >
                  {p.label} ({p.code})
                </button>
              ))}
            </div>
          </div>

          {/* Preferred Price Match Store */}
          <div className="qc-card p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
              <ShieldCheck className="h-4 w-4 text-[#114B3C]" />
              Magasin principal pour les Imbattables (Price Match)
            </div>
            <div className="flex gap-2">
              {["Maxi", "Walmart", "Super C"].map((store) => (
                <button
                  key={store}
                  type="button"
                  onClick={() => onChangePriceMatchStore(store)}
                  className={`flex-1 rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                    priceMatchStore === store
                      ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                      : "border-[#E5DFD3] bg-white text-[#535C57] hover:bg-[#FAF8F4]"
                  }`}
                >
                  {store}
                </button>
              ))}
            </div>
          </div>

          {/* Analytics Display Style Selector */}
          <div className="qc-card p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
              <BarChart3 className="h-4 w-4 text-[#114B3C]" />
              Style d&apos;affichage des statistiques et de l&apos;historique
            </div>
            <p className="text-xs text-[#535C57]">
              Choisis ton format préféré dans les fiches produits (modifiable en 1 clic à tout moment).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {ANALYTICS_STYLES.map((opt) => {
                const selected = analyticsViewStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeAnalyticsViewStyle(opt.id)}
                    className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                      selected
                        ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/20"
                        : "border-[#E5DFD3] bg-white hover:bg-[#FAF8F4]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-extrabold ${
                          selected ? "text-[#114B3C]" : "text-[#181C1A]"
                        }`}
                      >
                        {opt.title}
                      </span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          selected
                            ? "bg-[#114B3C] text-white"
                            : "bg-[#EFEAE0] text-[#535C57]"
                        }`}
                      >
                        {opt.badge}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-[#535C57]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Family Collaborative Real-time Sync (#9) */}
          <div className="qc-card p-4 flex items-center justify-between gap-3">
            <div>
              <div className="font-extrabold text-sm text-[#181C1A]">
                Liste familiale partagée en temps réel
              </div>
              <p className="text-xs text-[#535C57] mt-0.5">
                Actualise automatiquement ta liste toutes les 6 secondes : cochez les articles à
                deux dans le magasin ou ajoutez un oubli depuis la maison.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleFamilySync}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                familySyncEnabled
                  ? "bg-[#114B3C] text-white"
                  : "bg-[#EFEAE0] text-[#535C57]"
              }`}
            >
              {familySyncEnabled ? "Actif ✓" : "Off"}
            </button>
          </div>

          {/* Supabase / SQLite Price History Database Ingestion */}
          <div className="qc-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                <Database className="h-4 w-4 text-[#114B3C]" />
                Base d&apos;historique des prix québécois
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                  dbStats.backend === "supabase"
                    ? "bg-[#E6F2EE] text-[#114B3C]"
                    : "bg-[#EFEAE0] text-[#535C57]"
                }`}
              >
                {dbStats.backend === "supabase" ? "Supabase Cloud ✓" : "SQLite local (prêt Supabase)"}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#FAF8F4] p-2.5 border border-[#EFEAE0]">
                <div className="font-mono text-lg font-extrabold text-[#114B3C]">
                  {dbStats.totalSnapshots}
                </div>
                <div className="text-[10px] text-[#535C57]">Relevés enregistrés</div>
              </div>
              <div className="rounded-xl bg-[#FAF8F4] p-2.5 border border-[#EFEAE0]">
                <div className="font-mono text-lg font-extrabold text-[#181C1A]">
                  {dbStats.distinctMerchants}
                </div>
                <div className="text-[10px] text-[#535C57]">Bannières suivies</div>
              </div>
              <div className="rounded-xl bg-[#FAF8F4] p-2.5 border border-[#EFEAE0]">
                <div className="font-mono text-lg font-extrabold text-[#181C1A]">
                  {dbStats.distinctWeeks}
                </div>
                <div className="text-[10px] text-[#535C57]">Semaines d&apos;historique</div>
              </div>
            </div>

            <button
              type="button"
              disabled={syncingFlyers}
              onClick={async () => {
                setSyncingFlyers(true);
                setSyncFeedback(null);
                const res = await onRunBatchSync();
                setSyncFeedback(res.message);
                setSyncingFlyers(false);
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#181C1A] py-2.5 text-xs font-bold text-white hover:bg-[#114B3C] transition cursor-pointer disabled:opacity-60"
            >
              {syncingFlyers ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {syncingFlyers
                ? "Collecte des circulaires majeurs en cours…"
                : "Collecter tous les circulaires majeurs QC dans l'historique"}
            </button>
            {syncFeedback && (
              <p className="text-xs font-semibold text-[#114B3C]">{syncFeedback}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
