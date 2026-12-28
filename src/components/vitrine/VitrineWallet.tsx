"use client";

/**
 * Cartes de fidélité, style Vitrine : toutes les cartes côte à côte, puis une seule en plein écran,
 * toujours claire, à passer sous le lecteur de la caisse. Rien ici n'a besoin du réseau.
 */
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Camera, CreditCard, Plus, X } from "lucide-react";
import { useBackToClose } from "@/lib/back-layers";
import { formatCardNumberDisplay, sanitizeCardNumber } from "@/lib/barcode-svg";
import type { LoyaltyWalletCard, LoyaltyWalletProgramId } from "@/lib/types";
import { fitsFormat, isCardNumber, type CardFormat } from "@/lib/wallet-card";
import { useScreenAwake } from "../list/useInStore";
import { cardColor, getPresetById, QC_PROGRAM_PRESETS } from "../wallet/programs";
import { useCardCamera } from "../wallet/useCardCamera";
import { useCardCode } from "../wallet/useCardCode";
import { useModalFocus, VtChip, VtSelect, VtSheet } from "./parts";
import "../../app/vitrine-list.css";
import "../../app/vitrine-wallet.css";

export interface VitrineWalletProps {
  cards: LoyaltyWalletCard[];
  /** Un autre appareil est vraiment lié : les cartes y sont aussi. */
  syncLinked: boolean;
  onAddCard: (card: LoyaltyWalletCard) => void;
  onDeleteCard: (cardId: string) => void;
  onClose: () => void;
}

const bannersOf = (id: LoyaltyWalletProgramId) => (id === "custom" ? null : getPresetById(id).banners.replaceAll(" · ", ", "));

export function VitrineWallet({ cards, syncLinked, onAddCard, onDeleteCard, onClose }: VitrineWalletProps) {
  const [ref, keepFocus] = useModalFocus();
  const [shownId, setShownId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  useBackToClose(onClose);
  const shown = cards.find((c) => c.id === shownId) ?? null;

  return createPortal(
    <>
      <div
        ref={ref}
        className="vt-wallet"
        role="dialog"
        aria-modal="true"
        aria-label="Tes cartes de fidélité"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onClose();
          } else keepFocus(e);
        }}
      >
        <div className="vt-wallet-in">
          <header className="vt-wallet-top">
            <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer les cartes">
              <X aria-hidden="true" />
            </button>
            {cards.length > 0 && (
              <button type="button" className="vt-btn vt-primary" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                Ajouter une carte
              </button>
            )}
          </header>
          <h1>Tes cartes.</h1>
          {cards.length > 0 ? (
            <>
              <p className="vt-help">Touche une carte pour la montrer à la caisse.</p>
              <ul className="vt-wallet-grid">
                {cards.map((card) => (
                  <li key={card.id}>
                    <WalletCard card={card} onShow={() => setShownId(card.id)} />
                  </li>
                ))}
              </ul>
              <p className="vt-help">
                {syncLinked ? "Elles sont aussi sur tes appareils liés." : "Pour les avoir sur un autre appareil, lie-le dans Réglages."}
              </p>
            </>
          ) : (
            <div className="vt-wallet-none">
              <span aria-hidden="true">
                <CreditCard />
              </span>
              <p>PC Optimum, Scène+, Moi, Costco : garde-les toutes ici et montre la bonne à la caisse, même sans réseau.</p>
              <button type="button" className="vt-btn vt-primary" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                Ajouter ma première carte
              </button>
            </div>
          )}
        </div>
      </div>
      {shown && (
        <CardAtCheckout
          card={shown}
          cards={cards}
          onSwitch={setShownId}
          onDelete={() => {
            setShownId(null);
            onDeleteCard(shown.id);
          }}
          onBack={() => setShownId(null)}
          onDone={onClose}
        />
      )}
      {adding && (
        <AddCardSheet
          cards={cards}
          onAdd={(card) => {
            onAddCard(card);
            setAdding(false);
            setShownId(card.id);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </>,
    document.fullscreenElement ?? document.body
  );
}

function WalletCard({ card, onShow }: { card: LoyaltyWalletCard; onShow: () => void }) {
  const code = useCardCode(card);
  const banners = bannersOf(card.programId);
  return (
    <button type="button" className="vt-wallet-card" style={{ background: card.color }} onClick={onShow} aria-label={`Montrer la carte ${card.label}`}>
      <b>{card.label}</b>
      {banners && <small>{banners}</small>}
      <span className="vt-wallet-code" data-kind={code?.kind}>
        {code?.src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={code.src} alt="" />
        )}
        <span>{formatCardNumberDisplay(card.cardNumber)}</span>
      </span>
    </button>
  );
}

/** Une carte en plein écran, blanche et immobile : le lecteur de la caisse la lit du premier coup. */
function CardAtCheckout({
  card,
  cards,
  onSwitch,
  onDelete,
  onBack,
  onDone,
}: {
  card: LoyaltyWalletCard;
  cards: LoyaltyWalletCard[];
  onSwitch: (id: string) => void;
  onDelete: () => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const [ref, keepFocus] = useModalFocus();
  const code = useCardCode(card);
  useScreenAwake();
  useBackToClose(onBack);
  useEffect(() => {
    ref.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [card.id, ref]);
  return (
    <div
      ref={ref}
      className="vt-proof vt-checkout"
      role="dialog"
      aria-modal="true"
      aria-label={`Carte ${card.label}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onBack();
        } else keepFocus(e);
      }}
    >
      <header className="vt-proof-top">
        <button type="button" className="vt-round" onClick={onBack} aria-label="Retour à tes cartes">
          <ArrowLeft aria-hidden="true" />
        </button>
        {cards.length > 1 && (
          <div className="vt-checkout-others" role="group" aria-label="Changer de carte">
            {cards.map((c) => (
              <VtChip key={c.id} pressed={c.id === card.id} onClick={() => onSwitch(c.id)}>
                <i className="vt-list-dot" style={{ background: c.color }} />
                {c.label}
              </VtChip>
            ))}
          </div>
        )}
      </header>
      <div className="vt-proof-in">
        <section className="vt-checkout-card" aria-live="polite">
          <h1 style={{ background: card.color }}>{card.label}</h1>
          <div className="vt-checkout-code" data-kind={code?.kind}>
            {code?.src ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={code.src} alt={`${code.kind === "qr" ? "Code QR" : "Code-barres"} de la carte ${card.label}`} />
            ) : (
              !code && <p>Ce numéro ne peut pas devenir un code-barres. Donne-le à la caisse, ou ajoute la carte de nouveau en code QR.</p>
            )}
            <strong>{formatCardNumberDisplay(card.cardNumber)}</strong>
          </div>
        </section>
        <p className="vt-checkout-tip">Le lecteur hésite ? Monte la luminosité de ton écran.</p>
        <button type="button" className="vt-link vt-link-quiet" onClick={onDelete}>
          Retirer cette carte
        </button>
      </div>
      <div className="vt-proof-actions">
        <button type="button" className="vt-btn vt-primary" onClick={onDone}>
          Terminé
        </button>
      </div>
    </div>
  );
}

const FORMATS: Array<{ id: CardFormat; label: string }> = [
  { id: "CODE128", label: "Code-barres ordinaire" },
  { id: "EAN13", label: "Code-barres à 13 chiffres" },
  { id: "QR", label: "Code QR (carré)" },
];
/** Ni le navigateur ni un gestionnaire de mots de passe ne doit proposer une carte bancaire ici. */
const NO_AUTOFILL = { autoComplete: "off", "data-lpignore": "true", "data-1p-ignore": "true", "data-form-type": "other" };

function AddCardSheet({ cards, onAdd, onClose }: { cards: LoyaltyWalletCard[]; onAdd: (card: LoyaltyWalletCard) => void; onClose: () => void }) {
  const [programId, setProgramId] = useState<LoyaltyWalletProgramId>("pc_optimum");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [format, setFormat] = useState<CardFormat>(getPresetById("pc_optimum").defaultFormat);
  const [read, setRead] = useState(false);
  const onFound = useCallback((found: string, foundFormat: CardFormat) => {
    setNumber(found);
    setFormat(foundFormat);
    setRead(true);
  }, []);
  const [videoRef, camera] = useCardCamera(onFound);
  useBackToClose(onClose);

  const preset = getPresetById(programId);
  const clean = sanitizeCardNumber(number);
  const twin = isCardNumber(number) ? cards.find((c) => sanitizeCardNumber(c.cardNumber) === clean) : undefined;
  const fits = fitsFormat(number, format);
  const ready = isCardNumber(number) && fits && !twin;
  const help = twin
    ? `Tu as déjà cette carte : ${twin.label}.`
    : !fits
      ? "Un code-barres n’a que des chiffres et des lettres sans accent."
      : read
        ? "Numéro lu. Compare-le avec ta carte."
        : "Les chiffres sous le code-barres. Jamais une carte bancaire ni un NIP.";
  const nameField = (
    <label className="vt-amount vt-amount-note">
      <span>Nom sur la carte</span>
      <input
        type="text"
        {...NO_AUTOFILL}
        value={name}
        maxLength={40}
        placeholder={programId === "custom" ? "Ma boulangerie, mon café…" : preset.label}
        onChange={(e) => setName(e.target.value)}
      />
    </label>
  );

  return (
    <VtSheet title="Nouvelle carte" onClose={onClose}>
      <form
        className="vt-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!ready) return;
          onAdd({
            id: `lc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            programId,
            label: name.trim() || preset.label,
            cardNumber: clean,
            barcodeFormat: format,
            color: cardColor(preset, cards),
            createdAt: new Date().toISOString(),
          });
        }}
      >
        <div className="vt-programs" role="group" aria-label="Programme">
          {QC_PROGRAM_PRESETS.map((p) => (
            <VtChip key={p.id} pressed={p.id === programId} onClick={() => setProgramId(p.id)}>
              <i className="vt-list-dot" style={{ background: cardColor(p, cards) }} />
              {p.label}
            </VtChip>
          ))}
        </div>

        <div className="vt-scan" data-on={camera.active || undefined}>
          <video ref={videoRef} playsInline muted aria-label="Image de la caméra" />
          <button type="button" className="vt-btn vt-wide" onClick={() => (camera.active ? camera.stop() : void camera.start())}>
            <Camera aria-hidden="true" />
            {camera.active ? "Arrêter la caméra" : "Lire la carte avec la caméra"}
          </button>
          <p className="vt-help" aria-live="polite">
            {camera.active ? "Place le code-barres de ta carte devant la caméra." : camera.error}
          </p>
        </div>

        <label className="vt-amount vt-amount-note">
          <span>Numéro de la carte</span>
          <input
            type="text"
            inputMode={format === "QR" ? "text" : "numeric"}
            {...NO_AUTOFILL}
            value={number}
            maxLength={80}
            aria-invalid={Boolean(twin) || !fits}
            aria-describedby="vt-card-help"
            onChange={(e) => {
              setNumber(e.target.value);
              setRead(false);
            }}
          />
        </label>
        <p className="vt-help" id="vt-card-help" aria-live="polite">
          {help}
        </p>
        {programId === "custom" && nameField}
        <details className="vt-fold">
          <summary>{programId === "custom" ? "Type de code" : "Nom et type de code"}</summary>
          <div className="vt-scan-more">
            {programId !== "custom" && nameField}
            <div className="vt-amount vt-amount-note">
              <span>Ce qui est imprimé sur la carte</span>
              <VtSelect label="Ce qui est imprimé sur la carte" value={format} options={FORMATS} onChange={setFormat} />
            </div>
          </div>
        </details>
        <button type="submit" className="vt-btn vt-primary vt-wide" disabled={!ready}>
          Ajouter la carte
        </button>
      </form>
    </VtSheet>
  );
}
