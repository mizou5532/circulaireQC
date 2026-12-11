"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { keepScrollTop } from "@/lib/keep-scroll";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import {
  BarChart3,
  BookOpen,
  Bot,
  Check,
  Cloud,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  LayoutList,
  Link2,
  Loader2,
  MapPin,
  Monitor,
  Moon,
  Mouse,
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
  Terminal,
  Upload,
  X,
  Zap,
} from "lucide-react";
import { createDefaultAiAccess, generateAiApiKey, isMaskedAiApiKey, maskAiApiKey } from "@/lib/ai-key";
import {
  ACCENT_OPTIONS,
  DEFAULT_APPEARANCE,
  DESIGN_STYLE_OPTIONS,
  SURFACE_OPTIONS,
  type ContainerWidthId,
  type CornerStyleId,
  type DefaultCompareSortId,
  type DefaultFavOfferSortId,
  type DefaultFlyerViewId,
  type DefaultPromosSortId,
  type DefaultTimingFilterId,
  type DensityId,
  type FlyerGridStyleId,
  type FontScaleId,
  type FullscreenBackdropId,
  type SidebarPositionId,
  type StartTabId,
  type UiModeId,
  type UserAppearanceSettings,
  type WeightUnitDisplayId,
} from "@/lib/appearance";
import {
  clampDefaultStartZoom,
  DEFAULT_FLYER_DEVICE_NAV_PREFS,
  type FlyerDeviceNavPrefs,
  type FlyerInputMode,
  type FlyerZoomSensitivity,
} from "@/lib/flyer-gestures";
import { formatCAD } from "@/lib/pricing";
import type {
  AiAccessConfig,
  AnalyticsViewStyle,
  LoyaltyProgram,
  UserProfileState,
} from "@/lib/types";

export type SettingsSectionId = "theme" | "layout" | "grocery" | "sync" | "ai" | "data";

interface SettingsModalProps {
  open: boolean;
  initialSection?: SettingsSectionId;
  profile: UserProfileState;
  appearance: UserAppearanceSettings;
  deviceNavPrefs?: FlyerDeviceNavPrefs;
  onChangeDeviceNavPrefs?: (prefs: FlyerDeviceNavPrefs) => void;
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
  onUpdateAiAccess: (next: AiAccessConfig) => Promise<{ ok: boolean; message?: string }>;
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
    title: "Expert (Courbe escalier)",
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
  { id: "ai", label: "Connexion IA (MCP)", shortLabel: "IA", icon: Bot },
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
  deviceNavPrefs = DEFAULT_FLYER_DEVICE_NAV_PREFS,
  onChangeDeviceNavPrefs,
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
  onUpdateAiAccess,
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
  const [aiRevealKey, setAiRevealKey] = useState(false);
  const [aiGuideTab, setAiGuideTab] = useState<"mcp" | "openapi" | "prompt">("mcp");
  const [aiCopiedId, setAiCopiedId] = useState<string | null>(null);
  const [aiSaving, setAiSaving] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [regularPriceStats, setRegularPriceStats] = useState<{
    totalRegularSnapshots: number;
    distinctProducts: number;
    distinctMerchants: number;
    lastObservedAt: string | null;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Audit 11 déc. 2026 (C4) : changer le mode (ex. Nuit) ne fait plus sauter la fenêtre.
  const contentRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollTop = useRef<number | null>(null);
  const updateAppearanceKeepingScroll = (patch: Parameters<typeof onUpdateAppearance>[0]) => {
    pendingScrollTop.current = contentRef.current?.scrollTop ?? null;
    onUpdateAppearance(patch);
  };
  useLayoutEffect(() => {
    const el = contentRef.current;
    const top = pendingScrollTop.current;
    pendingScrollTop.current = null;
    if (!el || top === null) return;
    return keepScrollTop(el, top);
  }, [appearance]);

  useEffect(() => {
    if (!open || section !== "data") return;
    let cancelled = false;
    fetch("/api/regular-prices")
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            totalRegularSnapshots?: number;
            distinctProducts?: number;
            distinctMerchants?: number;
            lastObservedAt?: string | null;
          } | null
        ) => {
          if (!cancelled && data && typeof data.totalRegularSnapshots === "number") {
            setRegularPriceStats({
              totalRegularSnapshots: data.totalRegularSnapshots,
              distinctProducts: data.distinctProducts ?? 0,
              distinctMerchants: data.distinctMerchants ?? 0,
              lastObservedAt: data.lastObservedAt ?? null,
            });
          }
        }
      )
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, section]);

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

        {/* Mobile Tabs — V3.6 (QA 5 — A7) : les onglets passent à la ligne (« IA » et « Données »
            ne sont plus cachés hors écran à droite). */}
        <div className="relative sm:hidden shrink-0 border-b border-[#E5DFD3] bg-white">
        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2" role="tablist" aria-label="Sections des réglages">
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
              {/* V3.5 (P1-17) : statut HONNÊTE (jamais « Synchro active » sur un profil neuf) */}
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#7F8782]">
                <span>{profile.syncLinkedAt ? "Synchronisé multi-appareils ✓" : "Profil Cloud prêt"}</span>
                <span
                  className={`inline-flex h-2 w-2 rounded-full ${profile.syncLinkedAt ? "bg-[#1C9E63]" : "bg-[#CFC6B5]"}`}
                />
              </div>
              <div className="font-mono text-xs font-extrabold text-[#114B3C]">
                {profile.syncCode}
              </div>
              <div className="text-[10px] text-[#535C57]">
                {profile.syncLinkedAt
                  ? "Tes listes et réglages suivent ce code sur tes appareils liés."
                  : "Code à partager : scanne le code QR (Synchro & Région) sur ton autre appareil pour activer la synchro."}
              </div>
            </div>
          </aside>

          {/* Scrollable Settings Content */}
          <div ref={contentRef} className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 [overflow-anchor:none]">
            {/* =====================================================
                SECTION 1: THEME & COULEURS
               ===================================================== */}
            {section === "theme" && (
              <>
                {/* Live Mini Preview Banner */}
                <div className="qc-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                      <Sparkles className="h-4 w-4 text-[#114B3C]" />
                      <span>Aperçu instantané du thème actif</span>
                      <span className="rounded-full bg-[#E6F2EE] px-2.5 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                        {DESIGN_STYLE_OPTIONS.find((d) => d.id === appearance.designStyle)?.label ??
                          "Éditorial QC"}
                      </span>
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
                      <div
                        className={`h-10 w-10 bg-[#114B3C] text-white flex items-center justify-center font-extrabold text-sm shadow-xs shrink-0 ${
                          appearance.designStyle === "editorial" ? "rounded-xl" : "rounded-full"
                        }`}
                      >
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
                          <span className="text-[11px] text-[#535C57]">
                            Maxi · {appearance.weightUnit === "lb" ? "4,99\u00A0$/lb" : "1,10\u00A0$/100g"}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-lg font-black text-[#D94E28]">4,99&nbsp;$</span>
                      <span
                        className={`bg-[#114B3C] px-3 py-1.5 text-[11px] font-bold text-white ${
                          appearance.designStyle === "editorial" ? "rounded-xl" : "rounded-full"
                        }`}
                      >
                        + Liste
                      </span>
                    </div>
                  </div>
                </div>

                {/* Style visuel / Design global (Éditorial QC | Verre Liquide | Marché Frais) */}
                <div className="qc-card p-4 space-y-3" data-testid="design-style-picker">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                      <LayoutGrid className="h-4 w-4 text-[#114B3C]" />
                      Style visuel de l&apos;application
                    </div>
                    <span className="text-[11px] font-semibold text-[#7F8782]">
                      S&apos;applique tout de suite · Clair &amp; Sombre
                    </span>
                  </div>
                  <p className="text-xs text-[#535C57]">
                    Choisis l&apos;habillage et la disposition que tu préfères. Toute la logique,
                    tes favoris, tes listes et tes prix restent identiques.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    {DESIGN_STYLE_OPTIONS.map((opt) => {
                      const active = appearance.designStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`design-option-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => updateAppearanceKeepingScroll({ designStyle: opt.id })}
                          className={`group rounded-2xl border p-3 text-left transition cursor-pointer flex flex-col justify-between gap-2.5 ${
                            active
                              ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/25"
                              : "border-[#E5DFD3] bg-white hover:border-[#D5CEC0]"
                          }`}
                        >
                          {/* Miniature structural layout preview */}
                          <div
                            className="h-20 w-full rounded-xl border border-black/10 p-2 overflow-hidden flex flex-col justify-between qc-keep-light"
                            style={{ background: opt.previewBg }}
                            aria-hidden="true"
                          >
                            {opt.id === "liquid_glass" ? (
                              <div className="flex h-full gap-1.5">
                                <div
                                  className="w-1/3 h-full rounded-lg border border-white/80 p-1 flex flex-col gap-1 shadow-xs"
                                  style={{ background: "rgba(255,255,255,0.78)" }}
                                >
                                  <span
                                    className="h-2 w-full rounded-full"
                                    style={{ backgroundColor: opt.previewPrimary }}
                                  />
                                  <span className="h-1.5 w-4/5 rounded-full bg-slate-300" />
                                  <span className="h-1.5 w-3/5 rounded-full bg-slate-200" />
                                </div>
                                <div className="flex-1 grid grid-cols-2 gap-1">
                                  <div className="rounded-lg bg-white border border-black/5 p-1 flex flex-col justify-between">
                                    <span className="h-1.5 w-3/4 rounded-full bg-slate-700" />
                                    <span
                                      className="h-2 w-1/2 rounded-full"
                                      style={{ backgroundColor: opt.previewPrimary }}
                                    />
                                  </div>
                                  <div className="rounded-lg bg-white border border-black/5 p-1 flex flex-col justify-between">
                                    <span className="h-1.5 w-2/3 rounded-full bg-slate-700" />
                                    <span
                                      className="h-2 w-1/2 rounded-full"
                                      style={{ backgroundColor: opt.previewSecondary }}
                                    />
                                  </div>
                                </div>
                              </div>
                            ) : opt.id === "fresh_market" ? (
                              <div className="flex flex-col h-full justify-between gap-1">
                                <div className="h-4 w-full rounded-full bg-white border border-emerald-200 px-1.5 flex items-center justify-between shadow-xs">
                                  <span className="h-1.5 w-12 rounded-full bg-slate-300" />
                                  <span
                                    className="h-2.5 w-6 rounded-full"
                                    style={{ backgroundColor: opt.previewPrimary }}
                                  />
                                </div>
                                <div className="flex gap-1">
                                  <span
                                    className="h-2.5 w-7 rounded-full"
                                    style={{ backgroundColor: "#DDF3E6" }}
                                  />
                                  <span className="h-2.5 w-7 rounded-full bg-slate-100" />
                                  <span className="h-2.5 w-7 rounded-full bg-slate-100" />
                                </div>
                                <div className="grid grid-cols-2 gap-1 flex-1">
                                  <div className="rounded-lg bg-[#F2F6F2] border border-emerald-100 p-1" />
                                  <div className="rounded-lg bg-[#F2F6F2] border border-emerald-100 p-1" />
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col h-full justify-between gap-1.5">
                                <div className="h-3.5 w-full rounded-md bg-white border border-[#E5DFD3] px-1.5 flex items-center justify-between">
                                  <span
                                    className="h-1.5 w-6 rounded-full"
                                    style={{ backgroundColor: opt.previewPrimary }}
                                  />
                                  <span
                                    className="h-1.5 w-4 rounded-full"
                                    style={{ backgroundColor: opt.previewSecondary }}
                                  />
                                </div>
                                <div className="grid grid-cols-2 gap-1.5 flex-1">
                                  <div className="rounded-md bg-white border border-[#E5DFD3] p-1 flex flex-col justify-between">
                                    <span className="h-1.5 w-3/4 rounded-full bg-[#181C1A]/75" />
                                    <span
                                      className="h-1.5 w-1/2 rounded-full"
                                      style={{ backgroundColor: opt.previewPrimary }}
                                    />
                                  </div>
                                  <div className="rounded-md bg-white border border-[#E5DFD3] p-1 flex flex-col justify-between">
                                    <span className="h-1.5 w-2/3 rounded-full bg-[#181C1A]/75" />
                                    <span
                                      className="h-1.5 w-1/2 rounded-full"
                                      style={{ backgroundColor: opt.previewSecondary }}
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="text-xs font-extrabold text-[#181C1A]">
                                {opt.label}
                              </span>
                              {active ? (
                                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#114B3C] text-white">
                                  <Check className="h-3 w-3" />
                                </span>
                              ) : (
                                <span className="rounded-full bg-[#F4F1EA] px-2 py-0.5 text-[10px] font-bold text-[#535C57]">
                                  {opt.badge}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-semibold text-[#114B3C]">
                              {opt.tagline}
                            </div>
                            <p className="text-[10px] text-[#535C57] leading-snug">
                              {opt.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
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
                      const displayOpt =
                        opt.id === "warm" && appearance.designStyle === "liquid_glass"
                          ? {
                              ...opt,
                              label: "Clair Apple",
                              desc: "Fond perle translucide (défaut)",
                              previewBg: "linear-gradient(135deg, #EEF3FA 0%, #F5F2FB 100%)",
                              previewCard: "#FFFFFF",
                              previewBorder: "#D2D9E5",
                            }
                          : opt.id === "warm" && appearance.designStyle === "fresh_market"
                            ? {
                                ...opt,
                                label: "Blanc marché",
                                desc: "Fond blanc lumineux (défaut)",
                                previewBg: "#FFFFFF",
                                previewCard: "#F4F8F4",
                                previewBorder: "#DFE7E1",
                              }
                            : opt;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`surface-option-${opt.id}`}
                          aria-pressed={active}
                          onClick={() => updateAppearanceKeepingScroll({ surface: opt.id })}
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
                              background: displayOpt.previewBg,
                              borderColor: displayOpt.previewBorder,
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className="h-2 w-8 rounded-full"
                                style={{ backgroundColor: displayOpt.previewInk, opacity: 0.75 }}
                              />
                              {displayOpt.id === "auto" ? (
                                <Monitor className="h-3 w-3 text-[#535C57]" />
                              ) : displayOpt.isDark ? (
                                <Moon className="h-3 w-3 text-amber-300" />
                              ) : (
                                <Sun className="h-3 w-3 text-amber-500" />
                              )}
                            </div>
                            <div
                              className="h-4 w-full rounded-md border flex items-center px-1.5 gap-1"
                              style={{
                                backgroundColor: displayOpt.previewCard,
                                borderColor: displayOpt.previewBorder,
                              }}
                            >
                              <span className="h-1.5 w-4 rounded-full bg-[#114B3C]" />
                              <span className="h-1.5 w-3 rounded-full bg-[#D94E28] ml-auto" />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-[#181C1A]">
                              {displayOpt.label}
                            </span>
                            {active && <Check className="h-3.5 w-3.5 text-[#114B3C] shrink-0" />}
                          </div>
                          <div className="text-[10px] text-[#535C57] mt-0.5 leading-tight">
                            {displayOpt.desc}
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
                      const displayPal =
                        pal.id === "foret" && appearance.designStyle === "liquid_glass"
                          ? {
                              ...pal,
                              label: "Couleur du design (Bleu Apple)",
                              tagline: "Palette d'origine Verre Liquide",
                              primary: "#0066CC",
                              accent: "#BF3626",
                              soft: "#E8F3FF",
                            }
                          : pal.id === "foret" && appearance.designStyle === "fresh_market"
                            ? {
                                ...pal,
                                label: "Couleur du design (Basilic & corail)",
                                tagline: "Palette d'origine Marché Frais",
                                primary: "#147546",
                                accent: "#BD3827",
                                soft: "#E6F7EE",
                              }
                            : pal;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          onClick={() => updateAppearanceKeepingScroll({ accent: pal.id })}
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
                                style={{ backgroundColor: displayPal.primary }}
                              />
                              <span
                                className="h-6 w-6 rounded-full border-2 border-white shadow-xs"
                                style={{ backgroundColor: displayPal.accent }}
                              />
                              <span
                                className="h-5 w-5 rounded-full border-2 border-white shadow-xs"
                                style={{ backgroundColor: displayPal.soft }}
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-[#181C1A] truncate">
                                {displayPal.label}
                              </div>
                              <div className="text-[10px] text-[#535C57] truncate">
                                {displayPal.tagline}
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
                            onClick={() => updateAppearanceKeepingScroll({ cornerStyle: opt.id })}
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
                            onClick={() => updateAppearanceKeepingScroll({ fontScale: opt.id })}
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
                        updateAppearanceKeepingScroll({ reduceMotion: !appearance.reduceMotion })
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
                          onClick={() => updateAppearanceKeepingScroll({ uiMode: opt.id })}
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
                          onClick={() => updateAppearanceKeepingScroll({ flyerGridStyle: opt.id })}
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

                {/* Desktop Width & Shopping List Sidebar Position — V3.5 (A12) : masqué sur mobile */}
                <div className="qc-card p-4 space-y-4 hidden lg:block">
                  <div className="rounded-lg bg-[#F3EFE6] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[#535C57] inline-block">
                    Ordinateur uniquement
                  </div>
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
                          onClick={() => updateAppearanceKeepingScroll({ containerWidth: opt.id })}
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
                          onClick={() => updateAppearanceKeepingScroll({ sidebarPosition: opt.id })}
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
                          onClick={() => updateAppearanceKeepingScroll({ density: opt.id })}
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
                        updateAppearanceKeepingScroll({ showRecordsStrip: !appearance.showRecordsStrip })
                      }
                    />
                    <ToggleRow
                      title="Afficher « Meilleures aubaines de la semaine »"
                      description="Vitrine des meilleurs rabais du moment classés par rayon."
                      checked={appearance.showTopDealsStrip}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({ showTopDealsStrip: !appearance.showTopDealsStrip })
                      }
                    />
                  </div>

                  <div className="border-t border-[#EFEAE0] pt-3 space-y-2">
                    <div className="text-xs font-extrabold text-[#181C1A]">
                      Onglet ouvert au démarrage (ordinateur)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                      {(
                        [
                          { id: "circulaires", label: "Circulaires" },
                          { id: "promos", label: "Aubaines" },
                          { id: "favoris", label: "Favoris" },
                          { id: "comparer", label: "Comparer" },
                          { id: "planificateur", label: "Planificateur" },
                          { id: "liste", label: "Mes Listes" },
                        ] as Array<{ id: StartTabId; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateAppearanceKeepingScroll({ defaultStartTab: opt.id })}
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
                              <span className="whitespace-nowrap text-xs font-extrabold text-[#181C1A]">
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

                {/* V4 Multi-Accessory GPU Zoom & Navigation (Stored locally per device!) */}
                {onChangeDeviceNavPrefs && (
                  <div className="qc-card p-4 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                        <Mouse className="h-4 w-4 text-[#114B3C]" />
                        Navigation &amp; Zoom du circulaire
                      </div>
                      <span className="rounded-full bg-[#E6F2EE] border border-[#B6DDD0] px-2 py-0.5 text-[10px] font-extrabold text-[#114B3C]">
                        Mémorisé pour cet appareil
                      </span>
                    </div>
                    <p className="text-xs text-[#535C57] leading-relaxed">
                      En mode <strong>Auto</strong>, ta <strong>souris PC</strong> zoome directement à la
                      molette sous le curseur (Mode B), tandis que ton <strong>trackpad MacBook</strong> et
                      ton <strong>téléphone</strong> utilisent le pincement + glissement fluide (Mode A, avec
                      zoom 1 main sur mobile : double-tap + glisser). Ce réglage reste propre à cet appareil
                      et n&apos;écrase jamais tes autres appareils synchronisés.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(
                        [
                          {
                            id: "auto",
                            title: "✨ Auto (Recommandé)",
                            desc: "Souris = Mode B (molette zoome) · Trackpad & Tactile = Mode A",
                          },
                          {
                            id: "mouse",
                            title: "🖱️ Souris (Mode B)",
                            desc: "Molette zoome sous le curseur · Clic-glisser déplace",
                          },
                          {
                            id: "trackpad",
                            title: "💻 Trackpad (Mode A)",
                            desc: "2 doigts = glisser X/Y · Pincer = zoom fluide",
                          },
                          {
                            id: "touch",
                            title: "📱 Tactile (Mode A)",
                            desc: "Pincer + glisser + zoom 1 main (double-tap + glisser)",
                          },
                        ] as Array<{ id: FlyerInputMode; title: string; desc: string }>
                      ).map((opt) => {
                        const active = deviceNavPrefs.inputMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onChangeDeviceNavPrefs({ ...deviceNavPrefs, inputMode: opt.id })
                            }
                            className={`rounded-xl border p-2.5 text-left transition cursor-pointer ${
                              active
                                ? "border-[#114B3C] bg-[#F3FAF7] ring-1 ring-[#114B3C]/20"
                                : "border-[#E5DFD3] bg-white hover:bg-[#FAF8F4]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-xs font-extrabold text-[#181C1A]">
                                {opt.title}
                              </span>
                              {active && <Check className="h-3.5 w-3.5 text-[#114B3C] shrink-0" />}
                            </div>
                            <p className="text-[11px] text-[#535C57] mt-0.5 leading-snug">
                              {opt.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-[#EFEAE0]">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-bold text-[#535C57]">
                          Sensibilité du zoom
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: "slow", label: "Douce" },
                              { id: "normal", label: "Normale" },
                              { id: "fast", label: "Rapide" },
                            ] as Array<{ id: FlyerZoomSensitivity; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                onChangeDeviceNavPrefs({
                                  ...deviceNavPrefs,
                                  sensitivity: opt.id,
                                })
                              }
                              className={`rounded-xl border py-1.5 text-xs font-bold transition cursor-pointer ${
                                deviceNavPrefs.sensitivity === opt.id
                                  ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                                  : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center">
                        <ToggleRow
                          title="Inertie fluide au glissement"
                          description="Poursuit doucement l'élan après un glissement rapide (60/120 fps)."
                          checked={deviceNavPrefs.inertia}
                          onToggle={() =>
                            onChangeDeviceNavPrefs({
                              ...deviceNavPrefs,
                              inertia: !deviceNavPrefs.inertia,
                            })
                          }
                        />
                      </div>
                    </div>

                    {/* V4.1 Starting Zoom Picker (25% -> 150%, default 60%) + Top-of-page toggle */}
                    <div className="space-y-2.5 pt-3 border-t border-[#EFEAE0]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs font-extrabold text-[#181C1A]">
                            Zoom de départ à l&apos;ouverture du circulaire
                          </div>
                          <p className="text-[11px] text-[#535C57]">
                            Choisis la taille d&apos;affichage idéale pour cet écran (zoom libre de 25 % à 400 %).
                          </p>
                        </div>
                        <span className="rounded-lg bg-[#E6F2EE] border border-[#B6DDD0] px-2.5 py-1 font-mono text-xs font-black text-[#114B3C]">
                          {Math.round((deviceNavPrefs.defaultZoom ?? 0.6) * 100)} %
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {[0.4, 0.5, 0.6, 0.75, 1.0, 1.25].map((preset) => {
                          const active = Math.abs((deviceNavPrefs.defaultZoom ?? 0.6) - preset) < 0.02;
                          return (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                onChangeDeviceNavPrefs({
                                  ...deviceNavPrefs,
                                  defaultZoom: preset,
                                })
                              }
                              className={`rounded-xl border px-2.5 py-1.5 font-mono text-xs font-bold transition cursor-pointer ${
                                active
                                  ? "border-[#114B3C] bg-[#114B3C] text-white"
                                  : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57] hover:border-[#114B3C]"
                              }`}
                            >
                              {Math.round(preset * 100)} %{preset === 0.6 ? " (défaut)" : ""}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="font-mono text-[10px] font-bold text-[#7F8782]">25 %</span>
                        <input
                          type="range"
                          min={25}
                          max={150}
                          step={5}
                          value={Math.round((deviceNavPrefs.defaultZoom ?? 0.6) * 100)}
                          onChange={(e) =>
                            onChangeDeviceNavPrefs({
                              ...deviceNavPrefs,
                              defaultZoom: clampDefaultStartZoom(Number(e.target.value) / 100),
                            })
                          }
                          aria-label="Zoom de départ du circulaire en pourcentage"
                          className="flex-1 accent-[#114B3C] cursor-pointer"
                        />
                        <span className="font-mono text-[10px] font-bold text-[#7F8782]">150 %</span>
                      </div>

                      <div className="border-t border-[#EFEAE0] pt-1">
                        <ToggleRow
                          title="Toujours ouvrir tout en haut de la page au changement de page"
                          description="Lorsque tu passes à la page suivante ou précédente, le lecteur t'amène automatiquement au sommet de la page."
                          checked={deviceNavPrefs.scrollTopOnPageChange ?? true}
                          onToggle={() =>
                            onChangeDeviceNavPrefs({
                              ...deviceNavPrefs,
                              scrollTopOnPageChange: !(deviceNavPrefs.scrollTopOnPageChange ?? true),
                            })
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}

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
                            onClick={() => updateAppearanceKeepingScroll({ defaultFlyerView: opt.id })}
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
                              updateAppearanceKeepingScroll({ defaultFullscreenBackdrop: opt.id })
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
                      title="Ouvrir l'inspecteur latéral au clic sur un produit"
                      description="Affiche les détails et prix concurrents dans la barre de droite sans fenêtre pop-up (désactive pour ouvrir directement la fiche complète)."
                      checked={appearance.autoOpenInspector}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({ autoOpenInspector: !appearance.autoOpenInspector })
                      }
                    />
                    <ToggleRow
                      title="Replier la colonne des sections (gauche) par défaut"
                      description="Donne plus d'espace horizontal à la page du circulaire dès l'ouverture."
                      checked={appearance.defaultRailCollapsed}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({
                          defaultRailCollapsed: !appearance.defaultRailCollapsed,
                        })
                      }
                    />
                    <ToggleRow
                      title="Ouvrir le panneau Ma Liste / Inspecteur (droite) par défaut"
                      description="Garde ta liste d'achats visible à droite pendant que tu consultes le circulaire."
                      checked={appearance.defaultRightDockOpen}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({
                          defaultRightDockOpen: !appearance.defaultRightDockOpen,
                        })
                      }
                    />
                    <ToggleRow
                      title="Activer le Mode Encerclage rapide par défaut"
                      description="1 clic sur un produit dans le circulaire l'encercle et l'ajoute directement à ta liste."
                      checked={appearance.defaultQuickCircle}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({ defaultQuickCircle: !appearance.defaultQuickCircle })
                      }
                    />
                    <ToggleRow
                      title="Afficher les cadres cliquables (zones produits)"
                      description="Montre les contours subtils autour des produits interactifs sur la page."
                      checked={appearance.defaultShowHotspots}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({
                          defaultShowHotspots: !appearance.defaultShowHotspots,
                        })
                      }
                    />
                    <ToggleRow
                      title="Afficher les offres expirées (grisées) sur le circulaire"
                      description="Indique visuellement les spéciaux de fin de semaine déjà terminés (désactive pour les masquer complètement)."
                      checked={appearance.showExpiredOnFlyer}
                      onToggle={() =>
                        updateAppearanceKeepingScroll({
                          showExpiredOnFlyer: !appearance.showExpiredOnFlyer,
                        })
                      }
                    />
                  </div>
                </div>

                {/* V4.1 Default Filters & Sorting Preferences Across App */}
                <div className="qc-card p-4 space-y-3.5">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                    <SlidersHorizontal className="h-4 w-4 text-[#114B3C]" />
                    Filtres &amp; tris par défaut dans l&apos;application
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-[#535C57]">
                      Unité de comparaison au poids (partout dans l&apos;appli)
                    </div>
                    <div className="grid grid-cols-2 gap-1.5" data-testid="settings-weight-unit">
                      {(
                        [
                          {
                            id: "100g",
                            label: "$/100 g (par défaut)",
                            hint: "Convertit aussi les articles au /lb en $/100 g pour tout comparer sur la même base.",
                          },
                          {
                            id: "lb",
                            label: "$/lb (à la livre)",
                            hint: "Affiche tous les produits au poids à la livre partout (Favoris, Comparer, Aubaines, Liste).",
                          },
                        ] as Array<{ id: WeightUnitDisplayId; label: string; hint: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={appearance.weightUnit === opt.id}
                          onClick={() => updateAppearanceKeepingScroll({ weightUnit: opt.id })}
                          className={`rounded-xl border px-3 py-2 text-left transition cursor-pointer ${
                            appearance.weightUnit === opt.id
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          <div className="text-xs font-extrabold">{opt.label}</div>
                          <div className="mt-0.5 text-[10px] leading-snug opacity-85">
                            {opt.hint}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-[#EFEAE0] pt-3">
                    <div className="text-[11px] font-bold text-[#535C57]">
                      Période affichée par défaut (Aubaines, Favoris, Comparer)
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "active", label: "🟢 En cours" },
                          { id: "all", label: "📋 Tous" },
                          { id: "upcoming", label: "🟣 Sem. prochaine" },
                        ] as Array<{ id: DefaultTimingFilterId; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateAppearanceKeepingScroll({ defaultTimingFilter: opt.id })}
                          className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                            appearance.defaultTimingFilter === opt.id
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-[#EFEAE0] pt-3">
                    <div className="text-[11px] font-bold text-[#535C57]">
                      Tri par défaut des offres dans « ⭐ Mes Favoris »
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                      {(
                        [
                          {
                            id: "unit",
                            label: appearance.weightUnit === "lb" ? "$/lb · ml" : "$/100 ml-g",
                          },
                          { id: "per_container", label: "$/can. ou u." },
                          { id: "price", label: "Prix affiché" },
                          { id: "score", label: "Note /10" },
                          { id: "discount", label: "Rabais %" },
                        ] as Array<{ id: DefaultFavOfferSortId; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateAppearanceKeepingScroll({ defaultFavOfferSort: opt.id })}
                          className={`rounded-xl border py-2 px-2 text-xs font-bold transition cursor-pointer ${
                            appearance.defaultFavOfferSort === opt.id
                              ? "border-[#114B3C] bg-[#E6F2EE] text-[#114B3C]"
                              : "border-[#E5DFD3] bg-[#FAF8F4] text-[#535C57]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#EFEAE0] pt-3">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-bold text-[#535C57]">
                        Tri par défaut dans « 🔥 Aubaines »
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: "score", label: "Note /10" },
                            { id: "discount", label: "Rabais %" },
                            { id: "price", label: "Prix bas" },
                            {
                              id: "unit",
                              label: appearance.weightUnit === "lb" ? "$/lb-ml" : "$/100g-ml",
                            },
                          ] as Array<{ id: DefaultPromosSortId; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateAppearanceKeepingScroll({ defaultPromosSort: opt.id })}
                            className={`rounded-xl border py-1.5 text-xs font-bold transition cursor-pointer ${
                              appearance.defaultPromosSort === opt.id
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
                        Tri par défaut dans « Comparer »
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            { id: "price", label: "Meilleur prix" },
                            {
                              id: "unit",
                              label: appearance.weightUnit === "lb" ? "$/lb-ml" : "$/100g-ml",
                            },
                            { id: "score", label: "Note /10" },
                            { id: "discount", label: "Rabais %" },
                          ] as Array<{ id: DefaultCompareSortId; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateAppearanceKeepingScroll({ defaultCompareSort: opt.id })}
                            className={`rounded-xl border py-1.5 text-xs font-bold transition cursor-pointer ${
                              appearance.defaultCompareSort === opt.id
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
                          loading="lazy"
                          decoding="async"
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
                          {profile.syncLinkedAt ? "Ton code de synchro (appareils liés ✓)" : "Ton code à partager (aucun autre appareil lié pour l'instant)"}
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
                  {profile.postalCode === "H2X1Y4" && (
                    <p className="text-[11px] text-[#8F5D0B]">
                      Montréal (H2X1Y4 · défaut) — entre ton propre code postal pour voir les
                      circulaires de ton secteur.
                    </p>
                  )}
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
                SECTION 5: CONNEXION IA (MCP / REST / OPENAPI)
               ===================================================== */}
            {section === "ai" &&
              (() => {
                const origin =
                  typeof window !== "undefined"
                    ? window.location.origin
                    : "https://circulaire-qc.vercel.app";
                const mcpUrl = `${origin}/api/mcp`;
                const openApiUrl = `${origin}/api/ai/openapi.json`;
                const restUrl = `${origin}/api/ai/execute`;
                const llmsUrl = `${origin}/llms.txt`;
                const ai = profile.aiAccess;
                // Audit 11 déc. (B2) : sur un appareil lié, le serveur ne renvoie que la clé masquée.
                const keyIsMasked = isMaskedAiApiKey(ai?.apiKey);
                const activeKey = keyIsMasked ? "" : ai?.apiKey ?? "";

                const copySnippet = (id: string, value: string) => {
                  navigator.clipboard?.writeText(value);
                  setAiCopiedId(id);
                  setTimeout(() => {
                    setAiCopiedId((curr) => (curr === id ? null : curr));
                  }, 1800);
                };

                const mcpJsonConfig = JSON.stringify(
                  {
                    mcpServers: {
                      circulaireqc: {
                        type: "http",
                        url: mcpUrl,
                        headers: {
                          Authorization: `Bearer ${activeKey || "<TA_CLE_API_CIRCULAIREQC>"}`,
                        },
                      },
                    },
                  },
                  null,
                  2
                );

                const claudeCliCmd = `claude mcp add --transport http circulaireqc "${mcpUrl}" --header "Authorization: Bearer ${
                  activeKey || "<TA_CLE_API>"
                }"`;

                const universalPrompt = `Tu as un accès direct à mon compte CirculaireQC (circulaires d'épicerie du Québec, prix au 100g, listes d'épicerie, favoris, listes de magasins favoris et budget) sans passer par l'interface web.

- Serveur MCP (HTTP JSON-RPC 2.0) : ${mcpUrl}
- Passerelle REST : POST ${restUrl} (body: { "tool": "...", "arguments": { ... } })
- Schéma OpenAPI 3.1 : ${openApiUrl}
- Documentation IA : ${llmsUrl}
- En-tête d'authentification : Authorization: Bearer ${activeKey || "<TA_CLE_API>"}

Commence par appeler \`get_profile\` pour connaître ma région, mes listes et mes favoris, puis dis-moi comment tu peux m'aider pour mon épicerie cette semaine !`;

                const handleSaveAi = async (next: AiAccessConfig) => {
                  setAiSaving(true);
                  setAiTestResult(null);
                  try {
                    await onUpdateAiAccess(next);
                  } finally {
                    setAiSaving(false);
                  }
                };

                const handleTestAiConnection = async () => {
                  if (!ai?.apiKey || isMaskedAiApiKey(ai.apiKey)) return;
                  setAiTesting(true);
                  setAiTestResult(null);
                  try {
                    const res = await fetch("/api/mcp", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${ai.apiKey}`,
                        "X-Agent-Name": "Test CirculaireQC UI",
                      },
                      body: JSON.stringify({
                        jsonrpc: "2.0",
                        id: 1,
                        method: "tools/call",
                        params: { name: "get_profile", arguments: {} },
                      }),
                    });
                    const payload = (await res.json()) as {
                      result?: {
                        isError?: boolean;
                        structuredContent?: {
                          ok?: boolean;
                          data?: {
                            profile?: {
                              syncCode: string;
                              postalCode: string;
                              shoppingLists?: unknown[];
                              favoriteMerchants?: unknown[];
                            };
                          };
                        };
                        content?: Array<{ text?: string }>;
                      };
                      error?: { message?: string };
                    };

                    if (payload.error) {
                      setAiTestResult({
                        ok: false,
                        text: payload.error.message || "Erreur JSON-RPC",
                      });
                    } else if (payload.result?.isError) {
                      let errMsg = "Accès refusé";
                      try {
                        const parsed = JSON.parse(payload.result.content?.[0]?.text || "{}") as {
                          error?: string;
                        };
                        if (parsed.error) errMsg = parsed.error;
                      } catch {
                        // keep fallback
                      }
                      setAiTestResult({ ok: false, text: errMsg });
                    } else {
                      const p = payload.result?.structuredContent?.data?.profile;
                      setAiTestResult({
                        ok: true,
                        text: p
                          ? `Connexion MCP vérifiée ✓ · Profil ${p.syncCode} (${p.postalCode}) · ${
                              p.shoppingLists?.length ?? 0
                            } liste(s), ${p.favoriteMerchants?.length ?? 0} magasin(s) favori(s).`
                          : "Connexion MCP vérifiée avec succès ✓",
                      });
                    }
                  } catch {
                    setAiTestResult({
                      ok: false,
                      text: "Impossible de joindre /api/mcp pour le moment.",
                    });
                  } finally {
                    setAiTesting(false);
                  }
                };

                return (
                  <>
                    {/* Hero Explanation */}
                    <div className="qc-card p-4 space-y-2.5 bg-gradient-to-br from-[#F3FAF7] via-white to-[#FAF8F4]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                          <Bot className="h-4.5 w-4.5 text-[#114B3C]" />
                          Interface directe pour Intelligences Artificielles
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                            ai?.enabled
                              ? ai.allowWrite
                                ? "bg-[#E6F2EE] text-[#114B3C]"
                                : "bg-[#FDF4E3] text-[#8F5D0B]"
                              : "bg-[#EFEAE0] text-[#535C57]"
                          }`}
                        >
                          {ai?.enabled
                            ? ai.allowWrite
                              ? "Actif · Accès complet"
                              : "Actif · Lecture seule"
                            : "Non activé"}
                        </span>
                      </div>
                      <p className="text-xs text-[#535C57] leading-relaxed">
                        Connecte <strong>Claude, ChatGPT, Cursor, Windsurf, Gemini</strong> ou tout
                        agent IA directement à ton CirculaireQC via <strong>MCP</strong> ou{" "}
                        <strong>API OpenAPI / REST</strong>. Ton IA peut chercher les vrais spéciaux
                        du Québec, comparer au 100g, créer des{" "}
                        <strong>listes de magasins favoris</strong>, ajouter des{" "}
                        <strong>alertes de prix</strong> et bâtir ta{" "}
                        <strong>liste d&apos;épicerie complète</strong> — synchronisée en direct sur
                        ton ordinateur et ton téléphone en moins de 6 secondes !
                      </p>
                    </div>

                    {/* API Key & Permissions Card */}
                    <div className="qc-card p-4 space-y-3.5">
                      <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                        <KeyRound className="h-4 w-4 text-[#114B3C]" />
                        Clé d&apos;accès personnelle &amp; permissions
                      </div>

                      {!ai?.apiKey ? (
                        <div className="rounded-xl border border-dashed border-[#B6DDD0] bg-[#FAF8F4] p-4 text-center space-y-3">
                          <p className="text-xs text-[#535C57]">
                            Génère une clé sécurisée liée à ton profil Cloud{" "}
                            <span className="font-mono font-bold text-[#114B3C]">
                              {profile.syncCode}
                            </span>
                            . Tu peux la révoquer ou passer en lecture seule à tout moment.
                          </p>
                          <button
                            type="button"
                            disabled={aiSaving}
                            onClick={() =>
                              handleSaveAi(
                                createDefaultAiAccess(profile.syncCode, {
                                  enabled: true,
                                  allowWrite: true,
                                })
                              )
                            }
                            className="inline-flex items-center gap-2 rounded-xl bg-[#114B3C] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0C392D] transition cursor-pointer disabled:opacity-60"
                          >
                            {aiSaving ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Zap className="h-4 w-4" />
                            )}
                            Activer la connexion IA &amp; générer ma clé
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="divide-y divide-[#EFEAE0]">
                            <ToggleRow
                              title="Activer l'accès IA (MCP & API REST)"
                              description="Autorise les intelligences artificielles munies de ta clé à se connecter à ton profil."
                              checked={ai.enabled}
                              onToggle={() => handleSaveAi({ ...ai, enabled: !ai.enabled })}
                            />
                            <ToggleRow
                              title="Autoriser les modifications complètes (écriture)"
                              description="Permet à l'IA de créer/modifier tes listes d'épicerie, favoris, listes de magasins, essentiels, cartes et réglages. Désactive pour un accès lecture seule."
                              checked={ai.allowWrite}
                              onToggle={() => handleSaveAi({ ...ai, allowWrite: !ai.allowWrite })}
                            />
                          </div>

                          {/* API Key Display & Controls */}
                          <div className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-[#535C57]">
                                Ta clé API secrète (Bearer Token)
                              </span>
                              <button
                                type="button"
                                onClick={() => setAiRevealKey((v) => !v)}
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#114B3C] hover:underline cursor-pointer"
                              >
                                {aiRevealKey ? (
                                  <>
                                    <EyeOff className="h-3.5 w-3.5" />
                                    Masquer
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3.5 w-3.5" />
                                    Afficher
                                  </>
                                )}
                              </button>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="flex-1 min-w-[200px] rounded-lg border border-[#D5CEC0] bg-white px-3 py-2 font-mono text-[11px] font-bold text-[#181C1A] break-all select-all">
                                {aiRevealKey || keyIsMasked ? ai.apiKey : maskAiApiKey(ai.apiKey)}
                              </code>
                              <button
                                type="button"
                                disabled={keyIsMasked}
                                onClick={() => copySnippet("apikey", ai.apiKey)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#114B3C] px-3 py-2 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {aiCopiedId === "apikey" ? (
                                  <Check className="h-3.5 w-3.5" />
                                ) : (
                                  <Copy className="h-3.5 w-3.5" />
                                )}
                                {aiCopiedId === "apikey" ? "Copié !" : "Copier"}
                              </button>
                              <button
                                type="button"
                                disabled={aiSaving}
                                onClick={() =>
                                  handleSaveAi({
                                    ...ai,
                                    apiKey: generateAiApiKey(profile.syncCode),
                                    createdAt: new Date().toISOString(),
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-xl border border-[#D5CEC0] bg-white px-2.5 py-2 text-xs font-bold text-[#535C57] hover:border-[#D94E28] hover:text-[#D94E28] cursor-pointer"
                                title="Générer une nouvelle clé et invalider immédiatement l'ancienne"
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Régénérer
                              </button>
                            </div>

                            {keyIsMasked && (
                              <div className="text-[11px] text-[#535C57]">
                                Pour ta sécurité, la clé complète reste seulement sur l&apos;appareil
                                qui l&apos;a créée. Touche « Régénérer » pour en avoir une nouvelle ici.
                              </div>
                            )}

                            {ai.lastUsedAt && (
                              <div className="text-[10px] text-[#535C57]">
                                Dernière activité IA :{" "}
                                <strong>{ai.lastAgentName || "Agent IA"}</strong> ·{" "}
                                {new Date(ai.lastUsedAt).toLocaleString("fr-CA")}
                              </div>
                            )}
                          </div>

                          {/* Live MCP Connection Tester */}
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={aiTesting || aiSaving}
                              onClick={handleTestAiConnection}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-[#114B3C] bg-[#F3FAF7] px-3.5 py-2 text-xs font-extrabold text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer disabled:opacity-60"
                            >
                              {aiTesting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Zap className="h-3.5 w-3.5" />
                              )}
                              {aiTesting ? "Test MCP en cours…" : "Tester la connexion IA"}
                            </button>
                            {aiTestResult && (
                              <span
                                className={`text-xs font-bold ${
                                  aiTestResult.ok ? "text-[#114B3C]" : "text-[#D94E28]"
                                }`}
                              >
                                {aiTestResult.text}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {/* 1-Click Integration Snippets */}
                    <div className="qc-card p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                          <Terminal className="h-4 w-4 text-[#114B3C]" />
                          Brancher ton IA en 1 clic
                        </div>
                        <div className="inline-flex rounded-xl bg-[#F4F1EA] p-0.5 border border-[#E5DFD3]">
                          {(
                            [
                              { id: "mcp", label: "MCP (Claude / Cursor)" },
                              { id: "openapi", label: "ChatGPT / OpenAPI" },
                              { id: "prompt", label: "Prompt universel" },
                            ] as const
                          ).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setAiGuideTab(t.id)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                                aiGuideTab === t.id
                                  ? "bg-[#114B3C] text-white"
                                  : "text-[#535C57] hover:text-[#181C1A]"
                              }`}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {aiGuideTab === "mcp" && (
                        <div className="space-y-3">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#535C57]">
                              <span>URL du serveur MCP (Streamable HTTP)</span>
                              <button
                                type="button"
                                onClick={() => copySnippet("mcp-url", mcpUrl)}
                                className="inline-flex items-center gap-1 text-[#114B3C] hover:underline cursor-pointer"
                              >
                                {aiCopiedId === "mcp-url" ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {aiCopiedId === "mcp-url" ? "Copié !" : "Copier l'URL"}
                              </button>
                            </div>
                            <code className="block rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-1.5 font-mono text-[11px] text-[#181C1A] break-all">
                              {mcpUrl}
                            </code>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#535C57]">
                              <span>Configuration JSON (Claude Desktop / Cursor / Windsurf)</span>
                              <button
                                type="button"
                                onClick={() => copySnippet("mcp-json", mcpJsonConfig)}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#E6F2EE] px-2 py-0.5 text-[#114B3C] hover:bg-[#114B3C] hover:text-white transition cursor-pointer"
                              >
                                {aiCopiedId === "mcp-json" ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {aiCopiedId === "mcp-json" ? "Copié !" : "Copier JSON"}
                              </button>
                            </div>
                            <pre className="rounded-xl border border-[#E5DFD3] bg-[#181C1A] p-3 font-mono text-[11px] text-[#E6F2EE] overflow-x-auto leading-relaxed">
                              {mcpJsonConfig}
                            </pre>
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[#535C57]">
                              <span>Commande rapide Claude Code</span>
                              <button
                                type="button"
                                onClick={() => copySnippet("claude-cli", claudeCliCmd)}
                                className="inline-flex items-center gap-1 text-[#114B3C] hover:underline cursor-pointer"
                              >
                                {aiCopiedId === "claude-cli" ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {aiCopiedId === "claude-cli" ? "Copié !" : "Copier"}
                              </button>
                            </div>
                            <code className="block rounded-lg border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 font-mono text-[10px] text-[#181C1A] break-all">
                              {claudeCliCmd}
                            </code>
                          </div>
                        </div>
                      )}

                      {aiGuideTab === "openapi" && (
                        <div className="space-y-2.5 text-xs text-[#535C57]">
                          <p>
                            Dans <strong>ChatGPT (Custom GPT → Actions → Import from URL)</strong>,
                            <strong> Gemini</strong> ou <strong>n8n</strong>, colle simplement
                            l&apos;URL du schéma OpenAPI 3.1 ci-dessous puis choisis{" "}
                            <strong>Authentication : API Key → Bearer</strong> avec ta clé :
                          </p>
                          {[
                            { id: "openapi-url", label: "Schéma OpenAPI 3.1.0", url: openApiUrl },
                            { id: "rest-url", label: "Passerelle REST unifiée (POST)", url: restUrl },
                            { id: "llms-url", label: "Guide de découverte /llms.txt", url: llmsUrl },
                          ].map((row) => (
                            <div
                              key={row.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold text-[#181C1A]">
                                  {row.label}
                                </div>
                                <div className="font-mono text-[10px] text-[#535C57] truncate">
                                  {row.url}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => copySnippet(row.id, row.url)}
                                className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#D5CEC0] px-2.5 py-1 text-[11px] font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer"
                              >
                                {aiCopiedId === row.id ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {aiCopiedId === row.id ? "Copié !" : "Copier"}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {aiGuideTab === "prompt" && (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-[11px] text-[#535C57]">
                            <span>
                              Colle ce message dans n&apos;importe quelle IA capable d&apos;appeler
                              des requêtes HTTP ou MCP :
                            </span>
                            <button
                              type="button"
                              onClick={() => copySnippet("universal-prompt", universalPrompt)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#114B3C] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#0C392D] cursor-pointer shrink-0"
                            >
                              {aiCopiedId === "universal-prompt" ? (
                                <Check className="h-3 w-3" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {aiCopiedId === "universal-prompt" ? "Copié !" : "Copier le prompt"}
                            </button>
                          </div>
                          <pre className="rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] p-3 font-mono text-[11px] text-[#181C1A] whitespace-pre-wrap leading-relaxed">
                            {universalPrompt}
                          </pre>
                        </div>
                      )}
                    </div>

                    {/* Complete 24-Tool Capabilities Summary */}
                    <div className="qc-card p-4 space-y-2.5">
                      <div className="font-extrabold text-xs sm:text-sm text-[#181C1A]">
                        24 outils natifs accessibles à tes intelligences artificielles
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                        <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5 space-y-1">
                          <div className="font-extrabold text-[#114B3C]">
                            📰 Circulaires &amp; Prix (7)
                          </div>
                          <p className="text-[#535C57] leading-snug">
                            Lister circulaires QC, fouiller un circulaire, comparer au 100g, grandes
                            aubaines, analyse StatCan + historique, planificateur 1/2 arrêts &amp;
                            code-barres.
                          </p>
                        </div>
                        <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5 space-y-1">
                          <div className="font-extrabold text-[#114B3C]">
                            🛒 Listes d&apos;épicerie (8)
                          </div>
                          <p className="text-[#535C57] leading-snug">
                            Créer/gérer plusieurs listes, ajout unitaire ou complet en lot avec
                            meilleur rabais auto, Imbattable, coupons/remises et ordre des rayons.
                          </p>
                        </div>
                        <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5 space-y-1">
                          <div className="font-extrabold text-[#114B3C]">
                            ❤️ Favoris &amp; Listes de magasins (4)
                          </div>
                          <p className="text-[#535C57] leading-snug">
                            Épingler des bannières, créer des alertes de prix cibles et créer des
                            listes personnalisées de magasins favoris.
                          </p>
                        </div>
                        <div className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-2.5 space-y-1">
                          <div className="font-extrabold text-[#114B3C]">
                            💳 Profil, Budget &amp; Fidélité (5)
                          </div>
                          <p className="text-[#535C57] leading-snug">
                            Modifier région/préférences/thème, gérer les essentiels hebdo, archiver
                            le budget et ajouter des cartes de fidélité.
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                );
              })()}

            {/* =====================================================
                SECTION 6: DONNEES & SAUVEGARDE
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
                      <div className="text-[10px] text-[#535C57]">Bannières dans l&apos;historique</div>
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

                {/* Option D: Off-flyer Regular Shelf Prices (Home Server Agent) */}
                <div className="qc-card p-4 space-y-3" data-testid="regular-prices-card">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-extrabold text-sm text-[#181C1A]">
                      <Terminal className="h-4 w-4 text-[#114B3C]" />
                      Prix réguliers hors circulaire (Serveur maison)
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                        (regularPriceStats?.totalRegularSnapshots ?? 0) > 0
                          ? "bg-[#E6F2EE] text-[#114B3C]"
                          : "bg-[#EFEAE0] text-[#535C57]"
                      }`}
                    >
                      {(regularPriceStats?.totalRegularSnapshots ?? 0) > 0
                        ? "Actif ✓"
                        : "Prêt à brancher"}
                    </span>
                  </div>
                  <p className="text-xs text-[#535C57] leading-relaxed">
                    Ton MacBook Air serveur maison peut relever les prix normaux en rayon pour
                    démasquer les faux spéciaux et compléter les rabais manquants, en utilisant ta
                    clé API privée.
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl bg-[#FAF8F4] p-2.5 border border-[#EFEAE0]">
                      <div className="font-mono text-lg font-extrabold text-[#114B3C]">
                        {regularPriceStats ? regularPriceStats.totalRegularSnapshots : "—"}
                      </div>
                      <div className="text-[10px] text-[#535C57]">Prix rayon</div>
                    </div>
                    <div className="rounded-xl bg-[#FAF8F4] p-2.5 border border-[#EFEAE0]">
                      <div className="font-mono text-lg font-extrabold text-[#181C1A]">
                        {regularPriceStats ? regularPriceStats.distinctProducts : "—"}
                      </div>
                      <div className="text-[10px] text-[#535C57]">Produits suivis</div>
                    </div>
                    <div className="rounded-xl bg-[#FAF8F4] p-2.5 border border-[#EFEAE0]">
                      <div className="font-mono text-xs font-extrabold text-[#181C1A] pt-1">
                        {regularPriceStats?.lastObservedAt
                          ? new Date(regularPriceStats.lastObservedAt).toLocaleDateString("fr-CA", {
                              day: "numeric",
                              month: "short",
                            })
                          : "—"}
                      </div>
                      <div className="text-[10px] text-[#535C57] mt-0.5">Dernier relevé</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2 text-[11px]">
                    <code className="font-mono text-[#181C1A] break-all">
                      ./tools/home-server/install-macos.sh --test
                    </code>
                    <button
                      type="button"
                      onClick={() => setSection("ai")}
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-[#D5CEC0] px-2.5 py-1 text-[11px] font-bold text-[#114B3C] hover:bg-[#E6F2EE] cursor-pointer shrink-0"
                    >
                      <KeyRound className="h-3 w-3" />
                      Ma clé API
                    </button>
                  </div>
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
