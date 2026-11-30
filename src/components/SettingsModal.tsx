"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  BarChart3,
  BookOpen,
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  LayoutGrid,
  LayoutList,
  Link2,
  Loader2,
  MapPin,
  Monitor,
  Moon,
  Palette,
  QrCode,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Sun,
  Upload,
  X,
} from "lucide-react";
import {
  ACCENT_OPTIONS,
  DEFAULT_APPEARANCE,
  SURFACE_OPTIONS,
  type ContainerWidthId,
  type CornerStyleId,
  type DefaultFlyerViewId,
  type DensityId,
  type FlyerGridStyleId,
  type FontScaleId,
  type FullscreenBackdropId,
  type SidebarPositionId,
  type StartTabId,
  type UiModeId,
  type UserAppearanceSettings,
} from "@/lib/appearance";
import { formatCAD } from "@/lib/pricing";
import type { AnalyticsViewStyle, LoyaltyProgram, UserProfileState } from "@/lib/types";

export type SettingsSectionId = "theme" | "layout" | "grocery" | "sync" | "data";

interface SettingsModalProps {
  open: boolean;
  initialSection?: SettingsSectionId;
  profile: UserProfileState;
  appearance: UserAppearanceSettings;
  dbStats: {
    totalSnapshots: number;
    distinctMerchants: number;
    distinctWeeks: number;
    lastObservedAt: string | null;
    backend?: "supabase" | "sqlite";
  };
  onClose: () => void;
  onUpdateAppearance: (patch: Partial<UserAppearanceSettings>) => void;
  onResetAppearance: () => void;
  onToggleFamilySync: () => void;
  onToggleHalalPreference: () => void;
  onToggleLoyaltyCard: (card: LoyaltyProgram) => void;
  onChangeBudgetTarget: (target: number) => void;
  onChangePostalCode: (postalCode: string) => void;
  onChangePriceMatchStore: (store: string) => void;
  onChangeAnalyticsViewStyle: (style: AnalyticsViewStyle) => void;
  onLinkSyncCode: (code: string) => Promise<{ ok: boolean; message: string }>;
  onRunBatchSync: () => Promise<{ ok: boolean; message: string }>;
  onImportProfileJson: (raw: Partial<UserProfileState>) => { ok: boolean; message: string };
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
    desc: "Simple style Glouton : note /10, jauge et verdict instantané.",
  },
  {
    id: "courbe",
    title: "Courbe classique",
    badge: "Équilibré",
    desc: "Graphique lissé, score /100, plus bas, médiane et régulier.",
  },
  {
    id: "expert",
    title: "Expert Keepa",
    badge: "Détaillé",
    desc: "Courbe en escalier, relevés vérifiés et filtre anti-aberrations.",
  },
];

const LOYALTY_OPTIONS: Array<{ id: LoyaltyProgram; label: string; stores: string }> = [
  { id: "pc_optimum", label: "PC Optimum", stores: "Maxi, Provigo, Pharmaprix" },
  { id: "scene_plus", label: "Scène+", stores: "IGA, Rachelle Béry" },
  { id: "moi", label: "Moi", stores: "Metro, Super C, Jean Coutu, Adonis" },
];

const SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  shortLabel: string;
  icon: typeof Palette;
}> = [
  { id: "theme", label: "Thème & Couleurs", shortLabel: "Thème", icon: Palette },
  { id: "layout", label: "Disposition", shortLabel: "Disposition", icon: SlidersHorizontal },
  { id: "grocery", label: "Épicerie & Lecteur", shortLabel: "Épicerie", icon: ShoppingBasket },
  { id: "sync", label: "Synchro & Région", shortLabel: "Synchro", icon: Cloud },
  { id: "data", label: "Données & Backup", shortLabel: "Données", icon: Database },
];

function ToggleRow({
  title,
  description,
  checked,
  onToggle,
}: {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="text-xs sm:text-sm font-bold text-[#181C1A]">{title}</div>
        <p className="text-[11px] text-[#535C57] leading-snug mt-0.5">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition cursor-pointer ${
          checked ? "bg-[#114B3C]" : "bg-[#D5CEC0]"
        }`}
      >
        <span
          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition ${
            checked ? "translate-x-5.5" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsModal({
  open,
  initialSection = "theme",
  profile,
  appearance,
  dbStats,
  onClose,
  onUpdateAppearance,
  onResetAppearance,
  onToggleFamilySync,
  onToggleHalalPreference,
  onToggleLoyaltyCard,
  onChangeBudgetTarget,
  onChangePostalCode,
  onChangePriceMatchStore,
  onChangeAnalyticsViewStyle,
  onLinkSyncCode,
  onRunBatchSync,
  onImportProfileJson,
}: SettingsModalProps) {
  const [section, setSection] = useState<SettingsSectionId>(initialSection);
  const [postalInput, setPostalInput] = useState(profile.postalCode);
  const [budgetInput, setBudgetInput] = useState(String(profile.weeklyBudgetTarget));
  const [linkInput, setLinkInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrState, setQrState] = useState<{ code: string; url: string | null }>({
    code: "",
    url: null,
  });
  const [linkStatus, setLinkStatus] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [syncingFlyers, setSyncingFlyers] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !profile.syncCode || typeof window === "undefined") return;
    let cancelled = false;
    const syncUrl = `${window.location.origin}/?sync=${encodeURIComponent(profile.syncCode)}`;
    QRCode.toDataURL(syncUrl, {
      width: 180,
      margin: 1,
      color: { dark: "#114B3C", light: "#FFFFFF" },
    })
      .then((url) => {
        if (!cancelled) setQrState({ code: profile.syncCode, url });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, profile.syncCode]);

  if (!open || typeof document === "undefined") return null;

  const portalTarget = document.fullscreenElement ?? document.body;
  const qrDataUrl = qrState.code === profile.syncCode ? qrState.url : null;
  const syncUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?sync=${encodeURIComponent(profile.syncCode)}`
      : `/?sync=${encodeURIComponent(profile.syncCode)}`;

  const handleExportProfile = () => {
    const payload = JSON.stringify(profile, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `circulaireqc-sauvegarde-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<UserProfileState>;
      const res = onImportProfileJson(parsed);
      setImportFeedback(res.message);
    } catch {
      setImportFeedback("Fichier JSON invalide ou illisible.");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const isDefaultAppearance =
    JSON.stringify(appearance) === JSON.stringify(DEFAULT_APPEARANCE);

  return createPortal(
    <div
      className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Réglages CirculaireQC"
    >
      <div
        className="w-full max-w-4xl h-[92vh] sm:h-[85vh] max-h-[820px] flex flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-[#F7F5F0] border border-[#E5DFD3] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E5DFD3] bg-white px-4 sm:px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#E6F2EE] text-[#114B3C]">
              <Settings className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-extrabold text-sm sm:text-base text-[#181C1A] truncate">
                Réglages & Personnalisation
              </h2>
              <p className="text-[11px] text-[#535C57] truncate">
                Thème, couleurs, disposition, lecteur de circulaires & synchro Cloud
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
            aria-label="Fermer les réglages"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mobile Horizontal Tabs */}
        <div className="flex sm:hidden items-center gap-1.5 overflow-x-auto border-b border-[#E5DFD3] bg-white px-3 py-2 shrink-0">
          {SECTIONS.map((s) => {
            const Icon = s.icon;
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-bold transition cursor-pointer ${
                  active
                    ? "bg-[#114B3C] text-white"
                    : "bg-[#FAF8F4] text-[#535C57] border border-[#E5DFD3]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {s.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Main Body: Desktop Left Sidebar + Right Scrollable Pane */}
        <div className="flex flex-1 min-h-0">
          <aside className="hidden sm:flex w-56 shrink-0 flex-col justify-between border-r border-[#E5DFD3] bg-white p-3">
            <nav className="space-y-1">
              {SECTIONS.map((s) => {
                const Icon = s.icon;
                const active = section === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSection(s.id)}
                    className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-bold transition cursor-pointer ${
                      active
                        ? "bg-[#114B3C] text-white shadow-xs"
                        : "text-[#535C57] hover:bg-[#FAF8F4] hover:text-[#181C1A]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{s.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                <span>Synchro active</span>
                <span className="inline-flex h-2 w-2 rounded-full bg-[#1C9E63]" />
              </div>
              <div className="font-mono text-xs font-extrabold text-[#114B3C]">
                {profile.syncCode}
              </div>
              <div className="text-[10px] text-[#535C57]">
                Tes thèmes & réglages suivent ton profil sur tous tes appareils.
              </div>
            </div>
          </aside>

          {/* Scrollable Settings Content */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {/* =====================================================
                SECTION 1: THEME & COULEURS
               ===================================================== */}
            {section === "theme" && (
              <>
                {/* Live Mini Preview Banner */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                      <Sparkles className="h-4 w-4 text-[#114B3C]" />
                      Aperçu instantané du thème actif
                    </div>
                    {!isDefaultAppearance && (
                      <button
                        type="button"
                        onClick={onResetAppearance}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-2.5 py-1 text-[11px] font-bold text-[#535C57] hover:border-[#114B3C] hover:text-[#114B3C] cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Réinitialiser
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl border border-[#E5DFD3] bg-[#F7F5F0] p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-10 w-10 rounded-xl bg-[#114B3C] text-white flex items-center justify-center font-extrabold text-sm shadow-xs shrink-0">
                        QC
                      </div>
                      <div className="min-w-0">
                        <div className="font-extrabold text-sm text-[#181C1A] truncate">
                          Poitrine de poulet frais
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                            9,2/10 Aubaine
                          </span>
                          <span className="text-[11px] text-[#535C57]">Maxi · 1,10 $/100g</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-lg font-black text-[#D94E28]">4,99 $</span>
                      <span className="rounded-xl bg-[#114B3C] px-3 py-1.5 text-[11px] font-bold text-white">
                        + Liste
                      </span>
                    </div>
                  </div>
                </div>

                {/* Surface / Ambiance */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <Moon className="h-4 w-4 text-[#114B3C]" />
                    Ambiance & Mode jour / nuit
                  </div>
                  <p className="text-xs text-[#535C57]">
                    En mode Nuit ou Noir OLED, les codes-barres fidélité et preuves Imbattable
                    restent automatiquement sur fond blanc brillant pour la caisse.
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {SURFACE_OPTIONS.map((opt) => {
                      const active = appearance.surface === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ surface: opt.id })}
                          className={`group rounded-xl border p-2.5 text-left transition cursor-pointer ${
                            active
                              ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/25"
                              : "border-[#E5DFD3] bg-white hover:border-[#D5CEC0]"
                          }`}
                        >
                          {/* Mini UI surface swatch */}
                          <div
                            className="h-12 w-full rounded-lg border p-1.5 flex flex-col justify-between mb-2"
                            style={{
                              background: opt.previewBg,
                              borderColor: opt.previewBorder,
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className="h-2 w-8 rounded-full"
                                style={{ backgroundColor: opt.previewInk, opacity: 0.75 }}
                              />
                              {opt.id === "auto" ? (
                                <Monitor className="h-3 w-3 text-[#535C57]" />
                              ) : opt.isDark ? (
                                <Moon className="h-3 w-3 text-amber-300" />
                              ) : (
                                <Sun className="h-3 w-3 text-amber-500" />
                              )}
                            </div>
                            <div
                              className="h-4 w-full rounded-md border flex items-center px-1.5 gap-1"
                              style={{
                                backgroundColor: opt.previewCard,
                                borderColor: opt.previewBorder,
                              }}
                            >
                              <span className="h-1.5 w-4 rounded-full bg-[#114B3C]" />
                              <span className="h-1.5 w-3 rounded-full bg-[#D94E28] ml-auto" />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-[#181C1A]">
                              {opt.label}
                            </span>
                            {active && <Check className="h-3.5 w-3.5 text-[#114B3C] shrink-0" />}
                          </div>
                          <div className="text-[10px] text-[#535C57] mt-0.5 leading-tight">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Color Accent Palettes */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <Palette className="h-4 w-4 text-[#114B3C]" />
                    Palette de couleurs d&apos;accentuation
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {ACCENT_OPTIONS.map((pal) => {
                      const active = appearance.accent === pal.id;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ accent: pal.id })}
                          className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                            active
                              ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/25"
                              : "border-[#E5DFD3] bg-white hover:border-[#D5CEC0]"
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="flex items-center -space-x-1.5 shrink-0">
                              <span
                                className="h-6 w-6 rounded-full border-2 border-white shadow-xs"
                                style={{ backgroundColor: pal.primary }}
                              />
                              <span
                                className="h-6 w-6 rounded-full border-2 border-white shadow-xs"
                                style={{ backgroundColor: pal.accent }}
                              />
                              <span
                                className="h-5 w-5 rounded-full border-2 border-white shadow-xs"
                                style={{ backgroundColor: pal.soft }}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-[#181C1A] truncate">
                                {pal.label}
                              </div>
                              <div className="text-[10px] text-[#535C57] truncate">
                                {pal.tagline}
                              </div>
                            </div>
                          </div>
                          {active && (
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#114B3C] text-white">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shape, Font Scale & Motion */}
                <div className="qc-card p-4 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="text-xs font-extrabold text-[#181C1A]">
                        Style des coins (cartes & boutons)
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: "sharp", label: "Net", previewClass: "rounded-md" },
                            { id: "rounded", label: "Doux", previewClass: "rounded-xl" },
                            { id: "pill", label: "Arrondi+", previewClass: "rounded-2xl" },
                          ] as Array<{ id: CornerStyleId; label: string; previewClass: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateAppearance({ cornerStyle: opt.id })}
                            className={`flex flex-col items-center gap-1.5 border py-2 px-2 text-[11px] font-bold transition cursor-pointer ${opt.previewClass} ${
                              appearance.cornerStyle === opt.id
                                ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                            }`}
                          >
                            <span
                              className={`h-4 w-8 border-2 border-current ${opt.previewClass}`}
                            />
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-extrabold text-[#181C1A]">
                        Taille du texte
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: "sm", label: "Compact", sample: "A", cls: "text-xs" },
                            { id: "md", label: "Normal", sample: "A", cls: "text-sm" },
                            { id: "lg", label: "Grand", sample: "A", cls: "text-base" },
                          ] as Array<{
                            id: FontScaleId;
                            label: string;
                            sample: string;
                            cls: string;
                          }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateAppearance({ fontScale: opt.id })}
                            className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border py-2 px-2 transition cursor-pointer ${
                              appearance.fontScale === opt.id
                                ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                            }`}
                          >
                            <span className={`font-extrabold leading-none ${opt.cls}`}>
                              {opt.sample}
                            </span>
                            <span className="text-[11px] font-bold">{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-[#EFEAE0] pt-2">
                    <ToggleRow
                      title="Réduire les animations"
                      description="Désactive les transitions et effets de mouvement pour une navigation instantanée."
                      checked={appearance.reduceMotion}
                      onToggle={() =>
                        onUpdateAppearance({ reduceMotion: !appearance.reduceMotion })
                      }
                    />
                  </div>
                </div>
              </>
            )}

            {/* =====================================================
                SECTION 2: DISPOSITION & AFFICHAGE
               ===================================================== */}
            {section === "layout" && (
              <>
                {/* Interface Navigation Mode: Épuré (light) vs Complet (all exposed) */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                      <Sparkles className="h-4 w-4 text-[#114B3C]" />
                      Style de navigation &amp; allègement
                    </div>
                    <span className="rounded-full bg-[#E6F2EE] px-2 py-0.5 text-[10px] font-bold text-[#114B3C]">
                      {appearance.uiMode === "epure" ? "Mode Épuré actif" : "Mode Complet actif"}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          id: "epure",
                          title: "✨ Épuré (recommandé)",
                          desc: "Barre allégée (4 onglets + menu Plus ▾), page d'accueil aérée sans surcharge visuelle.",
                        },
                        {
                          id: "complet",
                          title: "🧩 Complet (tout visible)",
                          desc: "Affiche les 7 onglets, Cartes, Scanner et bandeaux d'aubaines directement à l'écran.",
                        },
                      ] as Array<{ id: UiModeId; title: string; desc: string }>
                    ).map((opt) => {
                      const active = appearance.uiMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ uiMode: opt.id })}
                          className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                            active
                              ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/20"
                              : "border-[#E5DFD3] bg-white hover:border-[#D5CEC0]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs sm:text-sm font-extrabold text-[#181C1A]">
                              {opt.title}
                            </span>
                            {active && <Check className="h-4 w-4 text-[#114B3C] shrink-0" />}
                          </div>
                          <p className="text-[11px] text-[#535C57] mt-1 leading-snug">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Flyer Grid Layout Style */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <LayoutGrid className="h-4 w-4 text-[#114B3C]" />
                    Disposition des circulaires
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          id: "cards",
                          title: "Cartes vitrine",
                          desc: "Grands logos HD, aéré et visuel (défaut).",
                          icon: LayoutGrid,
                        },
                        {
                          id: "compact",
                          title: "Grille dense",
                          desc: "Plus de bannières visibles d'un coup à l'écran.",
                          icon: LayoutGrid,
                        },
                        {
                          id: "list",
                          title: "Liste éditoriale",
                          desc: "Rangées horizontales rapides avec dates et badges.",
                          icon: LayoutList,
                        },
                      ] as Array<{
                        id: FlyerGridStyleId;
                        title: string;
                        desc: string;
                        icon: typeof LayoutGrid;
                      }>
                    ).map((opt) => {
                      const active = appearance.flyerGridStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ flyerGridStyle: opt.id })}
                          className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                            active
                              ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/20"
                              : "border-[#E5DFD3] bg-white hover:border-[#D5CEC0]"
                          }`}
                        >
                          {/* Mini wireframe */}
                          <div className="mb-2 rounded-lg bg-[#FAF8F4] border border-[#EFEAE0] p-2">
                            {opt.id === "cards" && (
                              <div className="grid grid-cols-3 gap-1.5">
                                <div className="h-7 rounded bg-[#E6F2EE] border border-[#B6DDD0]" />
                                <div className="h-7 rounded bg-[#E6F2EE] border border-[#B6DDD0]" />
                                <div className="h-7 rounded bg-[#E6F2EE] border border-[#B6DDD0]" />
                              </div>
                            )}
                            {opt.id === "compact" && (
                              <div className="grid grid-cols-5 gap-1">
                                {[0, 1, 2, 3, 4].map((i) => (
                                  <div
                                    key={i}
                                    className="h-6 rounded-sm bg-[#E6F2EE] border border-[#B6DDD0]"
                                  />
                                ))}
                              </div>
                            )}
                            {opt.id === "list" && (
                              <div className="space-y-1">
                                {[0, 1, 2].map((i) => (
                                  <div
                                    key={i}
                                    className="h-2.5 rounded-sm bg-[#E6F2EE] border border-[#B6DDD0]"
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-extrabold text-[#181C1A]">
                              {opt.title}
                            </span>
                            {active && <Check className="h-3.5 w-3.5 text-[#114B3C]" />}
                          </div>
                          <p className="text-[11px] text-[#535C57] mt-0.5 leading-snug">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Desktop Width & Shopping List Sidebar Position */}
                <div className="qc-card p-4 space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                      <Monitor className="h-4 w-4 text-[#114B3C]" />
                      Largeur de l&apos;interface (Ordinateur)
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: "compact", title: "Centré", sub: "1 240 px" },
                          { id: "standard", title: "Standard", sub: "1 600 px" },
                          { id: "wide", title: "Plein écran", sub: "100 % largeur" },
                        ] as Array<{ id: ContainerWidthId; title: string; sub: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ containerWidth: opt.id })}
                          className={`rounded-xl border py-2.5 px-3 text-center transition cursor-pointer ${
                            appearance.containerWidth === opt.id
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          <div className="text-xs font-extrabold">{opt.title}</div>
                          <div className="text-[10px] opacity-80">{opt.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[#EFEAE0] pt-3.5">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Position du panneau « Mes Listes » sur grand écran
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: "left", title: "À gauche", sub: "Liste à gauche" },
                          { id: "right", title: "À droite", sub: "Défaut" },
                          { id: "hidden", title: "Masqué", sub: "Max d'espace" },
                        ] as Array<{ id: SidebarPositionId; title: string; sub: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ sidebarPosition: opt.id })}
                          className={`rounded-xl border py-2.5 px-3 text-center transition cursor-pointer ${
                            appearance.sidebarPosition === opt.id
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          <div className="text-xs font-extrabold">{opt.title}</div>
                          <div className="text-[10px] opacity-80">{opt.sub}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 border-t border-[#EFEAE0] pt-3.5">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Densité de l&apos;espacement
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: "comfortable", title: "Aéré" },
                          { id: "standard", title: "Standard" },
                          { id: "compact", title: "Compact" },
                        ] as Array<{ id: DensityId; title: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ density: opt.id })}
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            appearance.density === opt.id
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          {opt.title}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Home Sections Visibility + Startup Tab */}
                <div className="qc-card p-4 space-y-3">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-[#7F8782]">
                    Sections sur la page Circulaires
                  </div>
                  <div className="divide-y divide-[#EFEAE0]">
                    <ToggleRow
                      title="Afficher « Raretés & Records de la semaine »"
                      description="Bande des plus bas prix historiques et rabais rares (35 %+)."
                      checked={appearance.showRecordsStrip}
                      onToggle={() =>
                        onUpdateAppearance({ showRecordsStrip: !appearance.showRecordsStrip })
                      }
                    />
                    <ToggleRow
                      title="Afficher « Meilleures aubaines de la semaine »"
                      description="Vitrine des meilleurs rabais du moment classés par rayon."
                      checked={appearance.showTopDealsStrip}
                      onToggle={() =>
                        onUpdateAppearance({ showTopDealsStrip: !appearance.showTopDealsStrip })
                      }
                    />
                  </div>

                  <div className="border-t border-[#EFEAE0] pt-3 space-y-2">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Onglet ouvert au démarrage (ordinateur)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {(
                        [
                          { id: "circulaires", label: "Circulaires" },
                          { id: "promos", label: "Grandes Promos" },
                          { id: "comparer", label: "Comparer" },
                          { id: "planificateur", label: "Planificateur" },
                          { id: "liste", label: "Mes Listes" },
                        ] as Array<{ id: StartTabId; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ defaultStartTab: opt.id })}
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            appearance.defaultStartTab === opt.id
                              ? "border-[#114B3C] bg-[#114B3C] text-white"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* =====================================================
                SECTION 3: EPICERIE & LECTEUR CIRCULAIRE
               ===================================================== */}
            {section === "grocery" && (
              <>
                {/* Price Match Store & Halal & Budget */}
                <div className="qc-card p-4 space-y-4">
                  <div className="space-y-2">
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
                            profile.priceMatchStore === store
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-white text-[#535C57] hover:bg-[#FAF8F4]"
                          }`}
                        >
                          {store}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#EFEAE0] pt-3">
                    <ToggleRow
                      title="Filtre Halal activé par défaut"
                      description="Active automatiquement le filtre Halal dans les aubaines, records et le planificateur."
                      checked={profile.halalPreference}
                      onToggle={onToggleHalalPreference}
                    />
                  </div>

                  {/* Loyalty Programs */}
                  <div className="border-t border-[#EFEAE0] pt-3 space-y-2">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Programmes de points actifs (calcul des prix nets)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {LOYALTY_OPTIONS.map((card) => {
                        const active = profile.loyaltyCards.includes(card.id);
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => onToggleLoyaltyCard(card.id)}
                            className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              active
                                ? "border-[#114B3C] bg-[#F3FAF7]"
                                : "border-[#E5DFD3] bg-white"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-extrabold text-[#181C1A]">
                                {card.label}
                              </span>
                              {active && <Check className="h-3.5 w-3.5 text-[#114B3C]" />}
                            </div>
                            <div className="text-[10px] text-[#535C57] mt-0.5">{card.stores}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Weekly Budget Target */}
                  <div className="border-t border-[#EFEAE0] pt-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[#181C1A]">
                        Objectif budget épicerie hebdomadaire
                      </span>
                      <span className="font-mono text-sm font-black text-[#114B3C]">
                        {formatCAD(profile.weeklyBudgetTarget)} / sem.
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={50}
                        max={500}
                        step={10}
                        value={Math.min(500, Math.max(50, profile.weeklyBudgetTarget))}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setBudgetInput(String(v));
                          onChangeBudgetTarget(v);
                        }}
                        className="flex-1 accent-[#114B3C] cursor-pointer"
                      />
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const parsed = Number(budgetInput);
                          if (Number.isFinite(parsed) && parsed >= 20 && parsed <= 2000) {
                            onChangeBudgetTarget(parsed);
                          }
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          type="number"
                          min={20}
                          max={2000}
                          value={budgetInput}
                          onChange={(e) => setBudgetInput(e.target.value)}
                          className="w-20 rounded-lg border border-[#D5CEC0] bg-[#FAF8F4] px-2 py-1 font-mono text-xs font-bold text-[#181C1A]"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                        >
                          OK
                        </button>
                      </form>
                    </div>
                  </div>
                </div>

                {/* Flyer Viewer Defaults */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <BookOpen className="h-4 w-4 text-[#114B3C]" />
                    Lecteur de circulaire par défaut
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-[#535C57]">
                        Mode d&apos;ouverture d&apos;un circulaire
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: "visual", label: "Visuel HD" },
                            { id: "grid", label: "Grille & Prix" },
                          ] as Array<{ id: DefaultFlyerViewId; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateAppearance({ defaultFlyerView: opt.id })}
                            className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                              appearance.defaultFlyerView === opt.id
                                ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-[#535C57]">
                        Fond en mode Plein écran
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: "matched", label: "Assorti" },
                            { id: "black", label: "Noir" },
                            { id: "white", label: "Blanc" },
                          ] as Array<{ id: FullscreenBackdropId; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onUpdateAppearance({ defaultFullscreenBackdrop: opt.id })
                            }
                            className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                              appearance.defaultFullscreenBackdrop === opt.id
                                ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                                : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="divide-y divide-[#EFEAE0] border-t border-[#EFEAE0] pt-1">
                    <ToggleRow
                      title="Activer le Mode Encerclage rapide par défaut"
                      description="1 clic sur un produit dans le circulaire l'encercle et l'ajoute directement à ta liste."
                      checked={appearance.defaultQuickCircle}
                      onToggle={() =>
                        onUpdateAppearance({ defaultQuickCircle: !appearance.defaultQuickCircle })
                      }
                    />
                    <ToggleRow
                      title="Afficher les cadres cliquables (zones produits)"
                      description="Montre les contours subtils autour des produits interactifs sur la page."
                      checked={appearance.defaultShowHotspots}
                      onToggle={() =>
                        onUpdateAppearance({
                          defaultShowHotspots: !appearance.defaultShowHotspots,
                        })
                      }
                    />
                  </div>
                </div>

                {/* Analytics Display Style Selector */}
                <div className="qc-card p-4 space-y-2.5">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <BarChart3 className="h-4 w-4 text-[#114B3C]" />
                    Style des graphiques et de l&apos;historique des prix
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {ANALYTICS_STYLES.map((opt) => {
                      const selected = (profile.analyticsViewStyle ?? "courbe") === opt.id;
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
              </>
            )}

            {/* =====================================================
                SECTION 4: SYNCHRO & REGION
               ===================================================== */}
            {section === "sync" && (
              <>
                {/* Desktop <-> Phone Cloud Sync + QR Code */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <Smartphone className="h-4 w-4 text-[#114B3C]" />
                    Synchroniser ordinateur et téléphone
                  </div>
                  <p className="text-xs text-[#535C57] leading-relaxed">
                    Prépare ta liste sur ordinateur, puis <strong>scanne le code QR</strong> avec
                    ton téléphone pour retrouver instantanément tes listes, tes cartes de fidélité
                    et ton thème.
                  </p>

                  <div className="flex flex-col sm:flex-row items-center gap-4 rounded-xl bg-[#F3FAF7] border border-[#B6DDD0] p-3.5">
                    {qrDataUrl ? (
                      <div className="qc-keep-light shrink-0 rounded-xl bg-white p-2 border border-[#D4EAE2] shadow-xs">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={qrDataUrl}
                          alt={`QR code de synchro ${profile.syncCode}`}
                          className="h-28 w-28"
                        />
                      </div>
                    ) : (
                      <div className="qc-keep-light h-28 w-28 shrink-0 rounded-xl bg-white border border-[#D4EAE2] flex items-center justify-center">
                        <QrCode className="h-8 w-8 text-[#114B3C]/40" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 text-center sm:text-left space-y-2 w-full">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#114B3C]">
                          Ton code de synchro actif
                        </div>
                        <div className="font-mono text-xl font-extrabold text-[#114B3C] tracking-wider">
                          {profile.syncCode}
                        </div>
                      </div>

                      <div className="flex flex-wrap justify-center sm:justify-start gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(profile.syncCode);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1800);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                        >
                          {copied ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copied ? "Code copié !" : "Copier le code"}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(syncUrl);
                            setCopiedLink(true);
                            setTimeout(() => setCopiedLink(false), 1800);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#114B3C] bg-white px-3 py-1.5 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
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
                      className="flex-1 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 font-mono text-xs uppercase text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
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

                {/* Family Sync */}
                <div className="qc-card p-4">
                  <ToggleRow
                    title="Liste familiale partagée en temps réel"
                    description="Actualise automatiquement ta liste toutes les 6 secondes : cochez les articles à deux dans le magasin ou ajoutez un oubli depuis la maison."
                    checked={profile.familySyncEnabled}
                    onToggle={onToggleFamilySync}
                  />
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
                      className="w-36 rounded-xl border border-[#D5CEC0] bg-[#FAF8F4] px-3 py-2 font-mono text-sm font-bold uppercase text-[#181C1A] focus:border-[#114B3C] focus:bg-white focus:outline-none"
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
                          profile.postalCode === p.code
                            ? "bg-[#114B3C] text-white"
                            : "bg-[#EFEAE0] text-[#535C57] hover:bg-[#E5DFD3]"
                        }`}
                      >
                        {p.label} ({p.code})
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* =====================================================
                SECTION 5: DONNEES & SAUVEGARDE
               ===================================================== */}
            {section === "data" && (
              <>
                {/* Supabase / SQLite Price History Database */}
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
                      {dbStats.backend === "supabase"
                        ? "Supabase Cloud ✓"
                        : "SQLite local (prêt Supabase)"}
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
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#114B3C] py-2.5 text-xs font-bold text-white hover:bg-[#0C392D] transition cursor-pointer disabled:opacity-60"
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

                {/* Local JSON Backup & Restore */}
                <div className="qc-card p-4 space-y-3">
                  <div className="font-extrabold text-sm text-[#181C1A]">
                    Sauvegarde & Restauration locale (JSON)
                  </div>
                  <p className="text-xs text-[#535C57] leading-relaxed">
                    Exporte une copie complète de tes listes, favoris, cartes de fidélité, parcours
                    des rayons et réglages d&apos;apparence sur ton appareil, ou restaure une
                    sauvegarde précédente.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleExportProfile}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exporter mon profil (.json)
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C] bg-white px-3.5 py-2 text-xs font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Importer une sauvegarde
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="application/json,.json"
                      onChange={handleImportFile}
                      className="hidden"
                    />
                  </div>
                  {importFeedback && (
                    <p className="text-xs font-semibold text-[#114B3C]">{importFeedback}</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    portalTarget
  );
}
