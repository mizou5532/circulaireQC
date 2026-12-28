"use client";

/**
 * Scanner, style Vitrine : une page faite pour l'allée. On vise, la réponse arrive en gros
 * (« En promotion. »), puis les offres. La lecture elle-même est dans `useBarcodeScanner`.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  Clock,
  Flashlight,
  ImagePlus,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  ScanBarcode,
  Search,
  ShieldCheck,
  Star,
  SwitchCamera,
  X,
} from "lucide-react";
import type { AnnotatedBarcodeOffer, BarcodePromoVerdictStatus } from "@/lib/barcode-matcher";
import { cleanBarcodeDigits } from "@/lib/barcode-utils";
import { isPriceMatchEligible } from "@/lib/item-actions";
import { isNavigableOffer, offerPeekFromFlyerItem, type OfferPeek } from "@/lib/offer-navigation";
import { formatUnitBadge } from "@/lib/pricing";
import type { FlyerItem, ShoppingListItem, WeightDisplayUnit } from "@/lib/types";
import { calmText } from "@/lib/vitrine-format";
import type { PriceMatchProofData } from "../PriceMatchSheet";
import { SAMPLE_BARCODES, useBarcodeScanner, type UnpricedScannedProductInput } from "../scanner/useBarcodeScanner";
import { ProductPhoto, ProductRow, sceneStyle, VtLayer } from "./parts";
import "../../app/vitrine-list.css";
import "../../app/vitrine-scanner.css";

export interface VitrineScannerProps {
  postalCode: string;
  priceMatchStore: string;
  weightUnit: WeightDisplayUnit;
  shoppingListItems: ShoppingListItem[];
  isInList: (id: number) => boolean;
  isWatched: (name: string) => boolean;
  onToggleList: (item: FlyerItem, options?: { isPriceMatch?: boolean }) => void;
  onAddUnpricedProduct: (product: UnpricedScannedProductInput) => void;
  onToggleListItemChecked: (itemId: string) => void;
  onToggleWatch: (item: FlyerItem, targetPrice: number | null) => void;
  onSelectItem: (item: FlyerItem) => void;
  onOpenPriceMatch: (proof: PriceMatchProofData) => void;
  onOpenInFlyer: (offer: OfferPeek) => void;
  onOpenInCompare: (query: string) => void;
  onClose: () => void;
}

const VERDICTS: Record<BarcodePromoVerdictStatus, { title: string; tone: "yes" | "soon" | "warn" | "no" }> = {
  on_sale_now: { title: "En promotion.", tone: "yes" },
  upcoming_sale: { title: "Bientôt en promotion.", tone: "soon" },
  variant_only: { title: "Une autre sorte est en promotion.", tone: "warn" },
  equivalent_only: { title: "Pas celui-ci, mais un semblable.", tone: "no" },
  not_on_sale: { title: "Pas en promotion.", tone: "no" },
};
const TONE_ICONS = { yes: Check, soon: Clock, warn: AlertTriangle, no: X };
/** Combien d'offres par groupe : en magasin, on veut une réponse, pas un catalogue. */
const MAX_ROWS = 6;

export function VitrineScanner(props: VitrineScannerProps) {
  const { postalCode, shoppingListItems, onClose } = props;
  const {
    videoRef,
    cameraActive,
    cameraStarting,
    cameraError,
    capabilities,
    torchOn,
    currentZoom,
    videoDevices,
    activeDeviceId,
    showScanTip,
    justLockedCode,
    photoDecoding,
    photoMessage,
    manualCode,
    setManualCode,
    manualValidation,
    customProductName,
    setCustomProductName,
    loading,
    result,
    lookupFailed,
    recentScans,
    exactOffers,
    variantOffers,
    equivalentOffers,
    listCrossCheck,
    syntheticProductItem,
    startCamera,
    stopCamera,
    lookupBarcode,
    handleToggleTorch,
    handleCycleZoom,
    handleSwitchCamera,
    handlePhotoSelected,
    handleSaveCustomName,
  } = useBarcodeScanner({ open: true, postalCode, shoppingListItems });
  const cameraInput = useRef<HTMLInputElement | null>(null);
  const galleryInput = useRef<HTMLInputElement | null>(null);
  const answerRef = useRef<HTMLHeadingElement | null>(null);
  /** Réponse qu'on vient de quitter pour scanner autre chose : elle ne revient pas si la caméra refuse. */
  const [left, setLeft] = useState<typeof result>(null);

  // Déjà autorisée une fois : la caméra s'ouvre avec la page, sans toucher de plus.
  useEffect(() => {
    let gone = false;
    navigator.permissions
      ?.query({ name: "camera" as PermissionName })
      .then((p) => {
        if (!gone && p.state === "granted") void startCamera();
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
  }, [startCamera]);

  // La réponse vient d'arriver : le lecteur d'écran et le clavier y vont tout de suite.
  useEffect(() => {
    if (result) answerRef.current?.focus({ preventScroll: true });
  }, [result]);

  const aiming = cameraActive || cameraStarting;
  const found = result && result !== left && !loading && !aiming ? result : null;
  const photoButtons = (
    <div className="vt-scanner-ways">
      <button type="button" className="vt-btn" disabled={photoDecoding} onClick={() => cameraInput.current?.click()}>
        <Camera aria-hidden="true" />
        Prendre une photo
      </button>
      <button type="button" className="vt-btn" disabled={photoDecoding} onClick={() => galleryInput.current?.click()}>
        <ImagePlus aria-hidden="true" />
        Mes photos
      </button>
    </div>
  );
  const pick = (file: File | undefined, input: HTMLInputElement) => {
    input.value = "";
    void handlePhotoSelected(file);
  };

  return (
    <VtLayer label="Scanner" className="vt-scanner" onClose={onClose}>
      <header className="vt-layer-top">
        <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer le scanner">
          <X aria-hidden="true" />
        </button>
      </header>
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" aria-label="Photo du code-barres" hidden onChange={(e) => pick(e.target.files?.[0], e.target)} />
      <input ref={galleryInput} type="file" accept="image/*" aria-label="Image du code-barres" hidden onChange={(e) => pick(e.target.files?.[0], e.target)} />

      {!found && (
        <>
          <h1>Scanner.</h1>
          <p className="vt-help">Vise le code-barres d’un produit : tu sais tout de suite s’il est en promotion.</p>
        </>
      )}

      <div className="vt-scanner-cols" data-away={Boolean(found)} inert={Boolean(found)}>
        <div>
          {/* La vidéo reste toujours dans la page : retirée, puis remise, elle se fige sur iPhone. */}
          <div className="vt-scanner-cam" data-on={cameraActive} data-read={Boolean(justLockedCode)}>
            <video ref={videoRef} playsInline autoPlay muted aria-label="Image de la caméra" />
            <span className="vt-scanner-frame" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            {cameraActive ? (
              <>
                <p className="vt-scanner-state" role="status">
                  {justLockedCode ? `Code lu : ${justLockedCode}` : showScanTip ? "Recule un peu et évite les reflets" : "Vise le code-barres"}
                </p>
                <div className="vt-scanner-tools">
                  {capabilities.supportsTorch && (
                    <button type="button" className="vt-round" aria-pressed={torchOn} aria-label="Lampe" onClick={() => void handleToggleTorch()}>
                      <Flashlight aria-hidden="true" />
                    </button>
                  )}
                  {capabilities.zoomRange && (
                    <button type="button" className="vt-round" aria-label={`Zoom, ${currentZoom.toLocaleString("fr-CA")} fois`} onClick={() => void handleCycleZoom()}>
                      {currentZoom.toLocaleString("fr-CA")}×
                    </button>
                  )}
                  {videoDevices.length > 1 && (
                    <button type="button" className="vt-round" aria-label="Changer de caméra" onClick={handleSwitchCamera}>
                      <SwitchCamera aria-hidden="true" />
                    </button>
                  )}
                  <button type="button" className="vt-round" aria-label="Arrêter la caméra" onClick={stopCamera}>
                    <CameraOff aria-hidden="true" />
                  </button>
                </div>
              </>
            ) : loading || photoDecoding ? (
              <div className="vt-scanner-idle" role="status">
                <Loader2 aria-hidden="true" className="vt-turn" />
                <p>{photoDecoding ? "Lecture de la photo…" : "On regarde dans les circulaires…"}</p>
              </div>
            ) : (
              <div className="vt-scanner-idle">
                <ScanBarcode aria-hidden="true" />
                <button type="button" className="vt-btn vt-primary" disabled={cameraStarting} onClick={() => void startCamera()}>
                  {cameraStarting ? "Ouverture…" : "Ouvrir la caméra"}
                </button>
              </div>
            )}
          </div>
          {(cameraError || photoMessage) && (
            <p className="vt-scanner-trouble" role="alert">
              <AlertTriangle aria-hidden="true" />
              <span>{calmText(cameraError ?? photoMessage)}</span>
            </p>
          )}
          {photoButtons}
        </div>

        <div className="vt-scanner-side">
          <form
            className="vt-form"
            onSubmit={(e) => {
              e.preventDefault();
              void lookupBarcode(manualCode);
            }}
          >
            <label htmlFor="vt-scanner-code">Ou tape les chiffres</label>
            <div className="vt-scanner-type">
              <input
                id="vt-scanner-code"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="065137961228"
                aria-describedby="vt-scanner-check"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
              />
              <button type="submit" className="vt-btn vt-primary" disabled={loading || cleanBarcodeDigits(manualCode).length < 6}>
                Vérifier
              </button>
            </div>
            <p id="vt-scanner-check" className="vt-help" role="status">
              {manualValidation && !manualValidation.checkDigitValid ? "Un chiffre semble faux : regarde encore l’étiquette." : ""}
            </p>
          </form>
          {recentScans.length > 0 && (
            <Group title="Derniers scans">
              {recentScans.map((r) => (
                <button key={r.code} type="button" className="vt-scanner-recent" onClick={() => void lookupBarcode(r.code)}>
                  <span>
                    <b>{r.label}</b>
                    <small>{[r.brand, r.onSale ? "en promotion" : null].filter(Boolean).join(", ") || r.formattedCode}</small>
                  </span>
                  <Search aria-hidden="true" />
                </button>
              ))}
            </Group>
          )}
          <Group title="Essayer avec un exemple">
            <div className="vt-chips vt-chips-wrap">
              {SAMPLE_BARCODES.map((s) => (
                <button key={s.code} type="button" className="vt-chip" onClick={() => void lookupBarcode(s.code, { hint: s.hint })}>
                  {s.label}
                </button>
              ))}
            </div>
          </Group>
        </div>
      </div>

      {found && (
        <div className="vt-scanner-found">
          <div className="vt-scanner-item" style={sceneStyle(syntheticProductItem?.name ?? found.code, syntheticProductItem?.aisle ?? null)}>
            {syntheticProductItem ? <ProductPhoto item={syntheticProductItem} eager /> : <ScanBarcode aria-hidden="true" />}
          </div>
          <div className="vt-scanner-answer">
            {found.product && syntheticProductItem ? (
              <Known {...props} answerRef={answerRef} result={found} product={found.product} item={syntheticProductItem} listCrossCheck={listCrossCheck}>
                <Offers {...props} title="Dans les circulaires" offers={exactOffers} />
                <Offers {...props} title="Autres sortes, à ne pas confondre" offers={variantOffers} />
                <Offers {...props} title="Semblables, d’autres marques" offers={equivalentOffers} />
              </Known>
            ) : (
              <>
                <h1 ref={answerRef} tabIndex={-1}>
                  {lookupFailed ? "Pas de réponse." : "Produit inconnu."}
                </h1>
                <p className="vt-scanner-line">
                  {lookupFailed
                    ? calmText(found.error)
                    : "Le code est bien lu, mais il n’est pas encore dans les bases ouvertes. C’est fréquent pour les marques maison."}
                </p>
                {lookupFailed && (
                  <button type="button" className="vt-btn" onClick={() => void lookupBarcode(found.code)}>
                    <RefreshCw aria-hidden="true" />
                    Réessayer
                  </button>
                )}
                <form className="vt-form" onSubmit={handleSaveCustomName}>
                  <label htmlFor="vt-scanner-name">C’est quoi ? On le retient pour la prochaine fois.</label>
                  <div className="vt-scanner-type">
                    <input
                      id="vt-scanner-name"
                      type="text"
                      autoComplete="off"
                      placeholder="Beurre Sans nom 454 g"
                      value={customProductName}
                      onChange={(e) => setCustomProductName(e.target.value)}
                    />
                    <button type="submit" className="vt-btn vt-primary" disabled={!customProductName.trim()}>
                      Chercher
                    </button>
                  </div>
                </form>
                <p className="vt-help">Code {found.formattedCode}</p>
                <Offers {...props} title="Trouvé avec son nom" offers={found.annotatedOffers} />
              </>
            )}
          </div>
          <div className="vt-scanner-again">
            <button
              type="button"
              className="vt-btn vt-primary vt-wide"
              onClick={() => {
                setLeft(result);
                void startCamera(activeDeviceId);
              }}
            >
              <ScanBarcode aria-hidden="true" />
              Scanner un autre produit
            </button>
          </div>
        </div>
      )}
    </VtLayer>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="vt-scanner-group" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

type Scan = ReturnType<typeof useBarcodeScanner>;
type Result = NonNullable<Scan["result"]>;

/** Le produit est reconnu : la réponse d'abord, puis ce qu'on peut en faire. */
function Known({
  result,
  product,
  item,
  listCrossCheck: onList,
  answerRef,
  isWatched,
  onAddUnpricedProduct,
  onToggleListItemChecked,
  onToggleWatch,
  onOpenInCompare,
  onClose,
  children,
}: VitrineScannerProps & {
  result: Result;
  product: NonNullable<Result["product"]>;
  item: FlyerItem;
  listCrossCheck: Scan["listCrossCheck"];
  answerRef: React.RefObject<HTMLHeadingElement | null>;
  children: ReactNode;
}) {
  const [added, setAdded] = useState(false);
  const verdict = VERDICTS[result.promoVerdict?.status ?? "not_on_sale"];
  const Icon = TONE_ICONS[verdict.tone];
  const watched = isWatched(item.name);
  const facts = [
    product.brand,
    product.quantity,
    product.isHalalLabeled ? "halal" : null,
    product.nutriscoreGrade ? `Nutri-Score ${product.nutriscoreGrade}` : null,
  ].filter(Boolean);

  return (
    <>
      <p className="vt-scanner-name">
        <b>{product.name}</b>
        {facts.length > 0 && <span>{facts.join(", ")}</span>}
      </p>
      <h1 ref={answerRef} tabIndex={-1} data-tone={verdict.tone} data-testid="barcode-promo-verdict">
        <i aria-hidden="true">
          <Icon />
        </i>
        {verdict.title}
      </h1>
      <p className="vt-scanner-line">
        {verdict === VERDICTS.not_on_sale
          ? "Aucune circulaire ne l’annonce cette semaine. Tu peux quand même l’ajouter à ta liste ou le suivre."
          : calmText(result.promoVerdict?.subtext)}
      </p>

      {onList.status !== "none" && onList.matchedItem && (
        <div className="vt-note-box">
          <div>
            <span>{calmText(onList.message)}</span>
          </div>
          {onList.status === "exact_in_list" && (
            <button type="button" className="vt-btn" onClick={() => onToggleListItemChecked(onList.matchedItem!.id)}>
              <Check aria-hidden="true" />
              {onList.matchedItem.checked ? "Décocher" : "Cocher"}
            </button>
          )}
        </div>
      )}

      {children}

      <div className="vt-scanner-ways">
        <button
          type="button"
          className="vt-btn"
          disabled={added}
          onClick={() => {
            onAddUnpricedProduct({
              name: item.name,
              brand: product.brand,
              aisle: item.aisle,
              imageUrl: product.imageUrl,
              barcode: result.formattedCode,
            });
            setAdded(true);
          }}
        >
          {added ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {added ? "Dans ma liste" : "Ajouter sans prix"}
        </button>
        <button type="button" className="vt-btn" aria-pressed={watched} onClick={() => onToggleWatch(item, null)}>
          <Star aria-hidden="true" />
          {watched ? "Suivi" : "Suivre"}
        </button>
        <button
          type="button"
          className="vt-btn"
          onClick={() => {
            onClose();
            onOpenInCompare([product.brand, product.name].filter(Boolean).join(" ").trim() || result.code);
          }}
        >
          <Search aria-hidden="true" />
          Comparer
        </button>
      </div>
      <p className="vt-help">Code {result.formattedCode}</p>
    </>
  );
}

function Offers({
  title,
  offers,
  weightUnit,
  priceMatchStore,
  isInList,
  onToggleList,
  onSelectItem,
  onOpenPriceMatch,
  onOpenInFlyer,
  onClose,
}: VitrineScannerProps & { title: string; offers: AnnotatedBarcodeOffer[] }) {
  if (offers.length === 0) return null;
  const more = offers.length - MAX_ROWS;
  return (
    <Group title={title}>
      <ul className="vt-scanner-offers">
        {offers.slice(0, MAX_ROWS).map(({ offer, caution, timingStatus, timingLabel }) => {
          const match = isPriceMatchEligible(offer, priceMatchStore);
          return (
            <li key={`${offer.flyerId}-${offer.id}`}>
              <ProductRow
                item={offer}
                weightUnit={weightUnit}
                inList={isInList(offer.id)}
                onOpen={() => onSelectItem(offer)}
                onToggleList={() => onToggleList(offer, { isPriceMatch: match })}
              />
              {(caution || timingStatus === "upcoming") && (
                <p className="vt-scanner-caution">
                  {timingStatus === "upcoming" ? <Clock aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
                  <span>{calmText(caution ?? timingLabel)}</span>
                </p>
              )}
              <div className="vt-scanner-do">
                {match && (
                  <button
                    type="button"
                    className="vt-btn"
                    aria-label={`Imbattable : montrer la preuve pour ${offer.name}`}
                    onClick={() =>
                      onOpenPriceMatch({
                        name: offer.name,
                        merchant: offer.merchant,
                        price: offer.price,
                        priceDisplay: offer.priceDisplay,
                        cutoutImageUrl: offer.cutoutImageUrl,
                        validFrom: offer.validFrom,
                        validTo: offer.validTo,
                        saleStory: offer.saleStory,
                        unitBadge: formatUnitBadge(offer.unitInfo, weightUnit),
                      })
                    }
                  >
                    <ShieldCheck aria-hidden="true" />
                    Imbattable
                  </button>
                )}
                {isNavigableOffer(offer) && (
                  <button
                    type="button"
                    className="vt-btn"
                    aria-label={`Voir ${offer.name} dans la circulaire ${offer.merchant}`}
                    onClick={() => {
                      onClose();
                      onOpenInFlyer(offerPeekFromFlyerItem(offer));
                    }}
                  >
                    <MapPin aria-hidden="true" />
                    Circulaire
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {more > 0 && <p className="vt-help">Et {more} de plus, avec « Comparer ».</p>}
    </Group>
  );
}
