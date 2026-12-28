"use client";

/**
 * Réglages, style Vitrine : les sections qui font quelque chose au lieu de régler une valeur.
 * Région et appareils, Assistant IA, Mes données, À propos.
 */
import { useRef, useState, type ReactNode } from "react";
import { Check, Copy, Download, ExternalLink, Eye, EyeOff, KeyRound, Link2, Loader2, RefreshCw, Upload, Zap } from "lucide-react";
import { aiConnectGuide, testAiConnection } from "@/lib/ai-connect";
import { createDefaultAiAccess, generateAiApiKey, isMaskedAiApiKey, maskAiApiKey } from "@/lib/ai-key";
import { CHANGELOG } from "@/lib/changelog";
import type { AiAccessConfig, UserProfileState } from "@/lib/types";
import { formatMoment, formatPostalCode, shortDay } from "@/lib/vitrine-format";
import { siteDiagnostic } from "@/lib/vitrine-settings";
import { downloadBackup, syncLink, useRegularPriceStats, useSyncQr } from "../settings/useSettingsData";
import { VtChip, VtSegment, VtSheet, VtSwitch } from "./parts";
import { plural } from "./stores";
import type { SettingRow, VitrineSettingsProps } from "./VitrineSettings";

const CITIES = [
  { label: "Montréal", code: "H2X1Y4" },
  { label: "Québec", code: "G1R4P5" },
  { label: "Laval", code: "H7T2Z7" },
  { label: "Longueuil", code: "J4K2T4" },
  { label: "Sherbrooke", code: "J1H1R4" },
  { label: "Gatineau", code: "J8X3X5" },
  { label: "Trois-Rivières", code: "G9A5E1" },
  { label: "Saguenay", code: "G7H5A9" },
];
const REPORT_URL = "https://github.com/mizou5532/circulaireQC/issues";
const POSTAL = /^[A-Z]\d[A-Z]\d[A-Z]\d$/;
const compact = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const number = (n: number) => n.toLocaleString("fr-CA");

type Guide = "claude" | "chatgpt" | "autre";

/** Tout ce que ces sections retiennent pendant que la page est ouverte. */
export function useSettingsTools(props: VitrineSettingsProps) {
  const { profile, onUpdateAiAccess, onLinkSyncCode } = props;
  const [copied, setCopied] = useState<{ id: string; ok: boolean } | null>(null);
  const [postal, setPostal] = useState(() => formatPostalCode(profile.postalCode));
  const [postalError, setPostalError] = useState(false);
  const [code, setCode] = useState("");
  const [link, setLink] = useState<{ busy: boolean; ok?: boolean; message?: string }>({ busy: false });
  const [reveal, setReveal] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [ai, setAi] = useState<{ busy: boolean; ok?: boolean; message?: string }>({ busy: false });
  const [guide, setGuide] = useState<Guide>("claude");
  const [backup, setBackup] = useState<{ raw?: Partial<UserProfileState>; message?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const qr = useSyncQr(profile.syncCode, true, "#1D1D1F");
  const regular = useRegularPriceStats(true);

  const copy = (id: string, text: string) => {
    const show = (ok: boolean) => {
      setCopied({ id, ok });
      setTimeout(() => setCopied((now) => (now?.id === id ? null : now)), 2200);
    };
    if (!navigator.clipboard) return show(false);
    navigator.clipboard.writeText(text).then(
      () => show(true),
      () => show(false)
    );
  };
  const saveAi = async (next: AiAccessConfig) => {
    setAi({ busy: true });
    const res = await onUpdateAiAccess(next);
    setAi(res.ok ? { busy: false } : { busy: false, ok: false, message: res.message });
  };
  const testAi = async (key: string) => {
    setAi({ busy: true });
    const res = await testAiConnection(key);
    setAi(
      res.ok
        ? {
            busy: false,
            ok: true,
            message: res.profile
              ? `Ça marche : ton assistant voit ${plural(res.profile.lists, "liste")} et ${plural(res.profile.stores, "magasin favori", "magasins favoris")}.`
              : "Ça marche.",
          }
        : { busy: false, ok: false, message: res.message }
    );
  };
  const linkDevice = async () => {
    const wanted = code.trim().toUpperCase();
    if (!wanted) return;
    setLink({ busy: true });
    const res = await onLinkSyncCode(wanted);
    setLink({ busy: false, ...res });
    if (res.ok) setCode("");
  };
  const readBackup = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text()) as Partial<UserProfileState>;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("format");
      setBackup({ raw });
    } catch {
      setBackup({ message: "Ce fichier n’est pas une sauvegarde de CirculaireQC." });
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  return {
    copied, copy, postal, setPostal, postalError, setPostalError, code, setCode, link, linkDevice, reveal, setReveal,
    replacing, setReplacing, ai, saveAi, testAi, guide, setGuide, backup, setBackup, readBackup, fileRef, qr, regular,
  };
}
type Tools = ReturnType<typeof useSettingsTools>;

function CopyButton({ id, text, label, tools, icon, disabled }: { id: string; text: string; label: string; tools: Tools; icon?: ReactNode; disabled?: boolean }) {
  const done = tools.copied?.id === id ? tools.copied : null;
  return (
    <button type="button" className="vt-btn" disabled={disabled} onClick={() => tools.copy(id, text)}>
      {done?.ok ? <Check aria-hidden="true" /> : (icon ?? <Copy aria-hidden="true" />)}
      <span aria-live="polite">{done ? (done.ok ? "Copié" : "Copie impossible") : label}</span>
    </button>
  );
}

/** `shown` : ce qu'on voit, quand le texte copié contient la clé et qu'elle est cachée. */
function Snippet({ id, title, text, shown = text, tools }: { id: string; title: string; text: string; shown?: string; tools: Tools }) {
  return (
    <div className="vt-set-code">
      <div>
        <b>{title}</b>
        <CopyButton id={id} text={text} label="Copier" tools={tools} />
      </div>
      <pre tabIndex={0} aria-label={title}>
        {shown}
      </pre>
    </div>
  );
}

const Answer = ({ of }: { of: { ok?: boolean; message?: string } }) => (
  <p className="vt-set-answer" role="status" data-ok={of.ok}>
    {of.message}
  </p>
);

/* ---------- Région et appareils ---------- */

export function regionRows(props: VitrineSettingsProps, t: Tools): SettingRow[] {
  const { profile, onChangePostalCode, onUpdatePrefs } = props;
  const pick = (code: string) => {
    t.setPostalError(false);
    t.setPostal(formatPostalCode(code));
    if (code !== profile.postalCode) onChangePostalCode(code);
  };
  return [
    {
      id: "secteur",
      title: "Code postal",
      help: "Pour voir les circulaires de ton secteur.",
      words: "ville région montréal québec laval longueuil sherbrooke gatineau trois-rivières saguenay",
      below: (
        <>
          <form
            className="vt-set-line"
            onSubmit={(e) => {
              e.preventDefault();
              const clean = compact(t.postal);
              if (POSTAL.test(clean)) pick(clean);
              else t.setPostalError(true);
            }}
          >
            <input
              type="text"
              className="vt-set-input vt-set-postal"
              aria-label="Code postal"
              aria-invalid={t.postalError}
              aria-describedby="vt-postal-help"
              autoComplete="postal-code"
              maxLength={7}
              value={t.postal}
              onChange={(e) => {
                t.setPostal(e.target.value.toUpperCase());
                t.setPostalError(false);
              }}
            />
            <button type="submit" className="vt-btn vt-primary" disabled={compact(t.postal) === profile.postalCode}>
              Changer
            </button>
          </form>
          <p id="vt-postal-help" className="vt-set-answer" role="status" data-ok={!t.postalError}>
            {t.postalError ? "Un code postal ressemble à H2X 1Y4." : ""}
          </p>
          <div className="vt-chips" role="group" aria-label="Ou choisir une ville">
            {CITIES.map((c) => (
              <VtChip key={c.code} pressed={profile.postalCode === c.code} onClick={() => pick(c.code)}>
                {c.label}
              </VtChip>
            ))}
          </div>
        </>
      ),
    },
    {
      id: "relier",
      title: "Relier un autre appareil",
      help: profile.syncLinkedAt
        ? "Tes appareils sont reliés : listes, cartes et réglages suivent partout."
        : "Vise ce code avec l’autre appareil : tes listes, tes cartes et tes réglages y arrivent.",
      words: "synchro téléphone ordinateur qr code partager",
      below: (
        <div className="vt-set-link">
          <span className="vt-set-qr">
            {t.qr && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.qr} alt="Code QR pour relier un autre appareil" width={180} height={180} />
            )}
          </span>
          <div>
            <strong>{profile.syncCode}</strong>
            <p className="vt-help">Donne ce code seulement à tes proches : il ouvre tes listes.</p>
            <div className="vt-chips">
              <CopyButton id="code" text={profile.syncCode} label="Copier le code" tools={t} />
              <CopyButton id="lien" text={syncLink(profile.syncCode)} label="Copier le lien" tools={t} icon={<Link2 aria-hidden="true" />} />
            </div>
          </div>
        </div>
      ),
    },
    {
      id: "rejoindre",
      title: "Utiliser le code d’un autre appareil",
      help: "Ses listes remplacent celles d’ici.",
      words: "synchro lier charger",
      below: (
        <>
          <form
            className="vt-set-line"
            onSubmit={(e) => {
              e.preventDefault();
              void t.linkDevice();
            }}
          >
            <input
              type="text"
              className="vt-set-input"
              aria-label="Code de l’autre appareil"
              placeholder="QC-XXXX-XXXX"
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={t.code}
              onChange={(e) => t.setCode(e.target.value.toUpperCase())}
            />
            <button type="submit" className="vt-btn vt-primary" disabled={t.link.busy || !t.code.trim()}>
              {t.link.busy ? "Un instant…" : "Relier"}
            </button>
          </form>
          <Answer of={t.link} />
        </>
      ),
    },
    {
      id: "famille",
      title: "Liste partagée en direct",
      help: "Elle se met à jour toute seule, pour cocher à deux en magasin.",
      words: "famille temps réel couple",
      control: (
        <VtSwitch label="Liste partagée en direct" checked={profile.familySyncEnabled} onChange={(familySyncEnabled) => onUpdatePrefs({ familySyncEnabled })} />
      ),
    },
  ];
}

/* ---------- Assistant IA ---------- */

export function aiRows({ profile }: VitrineSettingsProps, t: Tools): SettingRow[] {
  const ai = profile.aiAccess;
  const words = "ia mcp claude chatgpt cursor gemini clé api connexion";
  if (!ai?.apiKey) {
    return [
      {
        id: "creer",
        title: "Connecter mon assistant",
        help: "Claude, ChatGPT ou un autre peut chercher les prix, remplir ta liste et suivre tes favoris. Tu peux l’arrêter quand tu veux.",
        words,
        below: (
          <>
            <button
              type="button"
              className="vt-btn vt-primary"
              disabled={t.ai.busy}
              onClick={() => void t.saveAi(createDefaultAiAccess(profile.syncCode, { enabled: true, allowWrite: true }))}
            >
              <KeyRound aria-hidden="true" />
              {t.ai.busy ? "Un instant…" : "Créer ma clé"}
            </button>
            <Answer of={t.ai} />
          </>
        ),
      },
    ];
  }
  const masked = isMaskedAiApiKey(ai.apiKey);
  const g = aiConnectGuide(window.location.origin, ai.apiKey);
  const hideKey = (text: string) => (t.reveal || masked ? text : text.replaceAll(ai.apiKey, maskAiApiKey(ai.apiKey)));
  const snippets: Record<Guide, Array<[string, string, string]>> = {
    claude: [
      ["mcp-url", "Adresse à donner à Claude, Cursor ou Windsurf", g.mcpUrl],
      ["mcp-json", "Fichier de configuration", g.mcpJson],
      ["claude-cli", "Commande pour Claude Code", g.claudeCommand],
    ],
    chatgpt: [
      ["openapi-url", "Schéma à importer dans ChatGPT, Gemini ou n8n", g.openApiUrl],
      ["rest-url", "Adresse des requêtes", g.restUrl],
      ["llms-url", "Mode d’emploi pour l’assistant", g.llmsUrl],
    ],
    autre: [["prompt", "Message à coller dans la conversation", g.prompt]],
  };
  return [
    {
      id: "acces",
      title: "Autoriser mon assistant",
      help: ai.lastUsedAt ? `Dernière visite : ${ai.lastAgentName || "un assistant"}, ${formatMoment(ai.lastUsedAt)}.` : undefined,
      words,
      control: <VtSwitch label="Autoriser mon assistant" checked={ai.enabled} onChange={(enabled) => void t.saveAi({ ...ai, enabled })} />,
    },
    {
      id: "droits",
      title: "Il peut",
      words: `${words} lecture écriture modifier permission`,
      control: (
        <VtSegment
          label="Ce que l’assistant peut faire"
          value={ai.allowWrite ? "ecrire" : "lire"}
          options={[
            { id: "lire", label: "Lire" },
            { id: "ecrire", label: "Lire et modifier" },
          ]}
          onChange={(v) => void t.saveAi({ ...ai, allowWrite: v === "ecrire" })}
        />
      ),
    },
    {
      id: "cle",
      title: "Clé secrète",
      help: masked
        ? "La clé complète reste sur l’appareil qui l’a créée. Fais-en une nouvelle pour l’avoir ici."
        : "Comme un mot de passe : donne-la seulement à ton assistant.",
      words,
      below: (
        <>
          <code className="vt-set-key">{t.reveal || masked ? ai.apiKey : maskAiApiKey(ai.apiKey)}</code>
          {t.replacing ? (
            <div className="vt-set-ask" role="group" aria-label="Remplacer la clé">
              <p>L’ancienne clé cessera de marcher tout de suite.</p>
              <div className="vt-chips">
                <button
                  type="button"
                  className="vt-btn vt-primary"
                  onClick={() => {
                    t.setReplacing(false);
                    void t.saveAi({ ...ai, apiKey: generateAiApiKey(profile.syncCode), createdAt: new Date().toISOString() });
                  }}
                >
                  Remplacer la clé
                </button>
                <button type="button" className="vt-btn" onClick={() => t.setReplacing(false)}>
                  Garder l’ancienne
                </button>
              </div>
            </div>
          ) : (
            <div className="vt-chips">
              {!masked && (
                <button type="button" className="vt-btn" onClick={() => t.setReveal((v) => !v)}>
                  {t.reveal ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
                  {t.reveal ? "Cacher" : "Montrer"}
                </button>
              )}
              <CopyButton id="cle" text={ai.apiKey} label="Copier" tools={t} disabled={masked} />
              <button type="button" className="vt-btn" disabled={t.ai.busy} onClick={() => t.setReplacing(true)}>
                <RefreshCw aria-hidden="true" />
                Nouvelle clé
              </button>
              {!masked && (
                <button type="button" className="vt-btn" disabled={t.ai.busy || !ai.enabled} onClick={() => void t.testAi(ai.apiKey)}>
                  {t.ai.busy ? <Loader2 aria-hidden="true" className="vt-turn" /> : <Zap aria-hidden="true" />}
                  Essayer
                </button>
              )}
            </div>
          )}
          <Answer of={t.ai} />
        </>
      ),
    },
    {
      id: "brancher",
      title: "Brancher mon assistant",
      words,
      below: (
        <>
          <VtSegment
            label="Assistant à brancher"
            value={t.guide}
            options={[
              { id: "claude", label: "Claude" },
              { id: "chatgpt", label: "ChatGPT" },
              { id: "autre", label: "Un autre" },
            ]}
            onChange={t.setGuide}
          />
          {t.guide === "chatgpt" && (
            <p className="vt-help">Dans ton GPT : Actions, puis Importer depuis une adresse. Authentification : clé API, type Bearer.</p>
          )}
          {snippets[t.guide].map(([id, title, text]) => (
            <Snippet key={id} id={id} title={title} text={text} shown={hideKey(text)} tools={t} />
          ))}
        </>
      ),
    },
  ];
}

/* ---------- Mes données ---------- */

const Value = ({ children }: { children: ReactNode }) => <strong className="vt-set-value">{children}</strong>;

export function dataRows({ profile, dbStats, onImportProfileJson }: VitrineSettingsProps, t: Tools): SettingRow[] {
  const shelf = t.regular;
  const raw = t.backup?.raw;
  const has = (n: number | undefined, one: string, many?: string) => plural(n ?? 0, one, many);
  return [
    {
      id: "exporter",
      title: "Garder une copie",
      help: "Listes, favoris, cartes et réglages dans un fichier. Garde-le pour toi : il contient tes codes.",
      words: "sauvegarde exporter json télécharger backup",
      control: (
        <button type="button" className="vt-btn" onClick={() => downloadBackup(profile)}>
          <Download aria-hidden="true" />
          Exporter
        </button>
      ),
    },
    {
      id: "importer",
      title: "Reprendre une copie",
      help: "Elle remplace ce qui est ici.",
      words: "restaurer importer json sauvegarde",
      control: (
        <button type="button" className="vt-btn" onClick={() => t.fileRef.current?.click()}>
          <Upload aria-hidden="true" />
          Importer
        </button>
      ),
      below: (
        <>
          <input
            ref={t.fileRef}
            type="file"
            hidden
            accept="application/json,.json"
            aria-label="Fichier de sauvegarde"
            onChange={(e) => void t.readBackup(e.target.files?.[0])}
          />
          <Answer of={{ ok: !t.backup?.message, message: t.backup?.message }} />
          {raw && (
            <VtSheet title="Reprendre cette copie ?" onClose={() => t.setBackup(null)}>
              <p>
                Elle contient {has(raw.shoppingLists?.length, "liste")}, {has(raw.favoriteProducts?.length, "produit suivi", "produits suivis")} et{" "}
                {has(raw.loyaltyWallet?.length, "carte")}. Ce que tu as ici ({has(profile.shoppingLists?.length, "liste")},{" "}
                {has(profile.favoriteProducts?.length, "produit suivi", "produits suivis")}, {has(profile.loyaltyWallet?.length, "carte")}) sera remplacé.
              </p>
              <div className="vt-form">
                <button
                  type="button"
                  className="vt-btn vt-primary vt-wide"
                  onClick={() => {
                    const res = onImportProfileJson(raw);
                    t.setBackup(res.ok ? null : { message: res.message });
                  }}
                >
                  Remplacer par la copie
                </button>
                <button type="button" className="vt-btn vt-wide" onClick={() => downloadBackup(profile)}>
                  <Download aria-hidden="true" />
                  Exporter d’abord ce que j’ai ici
                </button>
              </div>
            </VtSheet>
          )}
        </>
      ),
    },
    {
      id: "prix",
      title: "Prix gardés en mémoire",
      help:
        dbStats.totalSnapshots > 0
          ? `${plural(dbStats.distinctMerchants, "magasin")}, ${plural(dbStats.distinctWeeks, "semaine")}. La collecte se fait toute seule.`
          : "La collecte se fait toute seule.",
      words: "historique relevés base",
      control: <Value>{dbStats.totalSnapshots > 0 ? number(dbStats.totalSnapshots) : "—"}</Value>,
    },
    {
      id: "releve",
      title: "Dernier relevé",
      words: "mise à jour prix",
      control: <Value>{formatMoment(dbStats.lastObservedAt)}</Value>,
    },
    {
      id: "reguliers",
      title: "Prix réguliers relevés en magasin",
      help: "Ils servent à démasquer les faux spéciaux.",
      words: "rayon serveur maison",
      control: (
        <Value>
          {!shelf ? "—" : shelf.totalRegularSnapshots > 0 ? `${number(shelf.totalRegularSnapshots)}, ${shortDay(shelf.lastObservedAt)}` : "Aucun"}
        </Value>
      ),
    },
  ];
}

/* ---------- À propos ---------- */

export function aboutRows({ profile, appearance, dbStats, onOpenHelp }: VitrineSettingsProps, t: Tools): SettingRow[] {
  const diagnostic = () =>
    siteDiagnostic({
      build: process.env.SITE_BUILD_TIME,
      commit: process.env.SITE_COMMIT,
      browser: navigator.userAgent,
      screen: `${window.innerWidth} × ${window.innerHeight}`,
      online: navigator.onLine,
      installed: window.matchMedia("(display-mode: standalone)").matches,
      appearance,
      linked: Boolean(profile.syncLinkedAt),
      lists: profile.shoppingLists?.length ?? 0,
      favorites: profile.favoriteProducts?.length ?? 0,
      lastPrice: dbStats.lastObservedAt,
    });
  return [
    {
      id: "version",
      title: "Mise à jour du site",
      words: "version date",
      control: <Value>{formatMoment(process.env.SITE_BUILD_TIME)}</Value>,
    },
    {
      id: "nouveau",
      title: "Quoi de neuf",
      words: "journal changements nouveautés",
      below: (
        <div>
          {CHANGELOG.map((c, i) => (
            <details key={c.date} className="vt-fold" open={i === 0}>
              <summary>
                {c.title} <span>{shortDay(c.date)}</span>
              </summary>
              <ul className="vt-set-news">
                {c.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      ),
    },
    {
      id: "aide",
      title: "Aide",
      words: "question comment faire raccourcis",
      control: (
        <button type="button" className="vt-btn" onClick={onOpenHelp}>
          Ouvrir l’aide
        </button>
      ),
    },
    {
      id: "probleme",
      title: "Signaler un problème",
      help: "Colle le diagnostic dans ton message. Il ne contient ni code, ni clé, ni liste.",
      words: "bogue erreur diagnostic github",
      below: (
        <div className="vt-chips">
          <CopyButton id="diagnostic" text={diagnostic()} label="Copier le diagnostic" tools={t} />
          <a className="vt-btn" href={REPORT_URL} target="_blank" rel="noreferrer">
            Écrire sur GitHub
            <ExternalLink aria-hidden="true" />
          </a>
        </div>
      ),
    },
  ];
}
