"use client";

/** Magasins et circulaires en cartes, tuiles ou lignes, et le choix du cahier : accueil et recherche. */
import { useState } from "react";
import { ChevronRight, Star } from "lucide-react";
import { splitGroupForPicker, type MerchantGroup } from "@/lib/flyer-groups";
import { formatQuebecFlyerTitle } from "@/lib/flyer-title";
import { hasExactBannerLogo, resolveHighResBannerLogo } from "@/lib/search-taxonomy";
import type { FlyerSummary } from "@/lib/types";
import { plainLabel, validityLabel, weekSentence } from "@/lib/vitrine-format";
import { MerchantLogo, VtSheet } from "./parts";

export const plural = (n: number, one: string, many = `${one}s`) => `${n}\u00a0${n > 1 ? many : one}`;

/** « 3 cahiers, finit mer. 30 déc. » */
function groupLine(group: MerchantGroup): string {
  const f = group.primary.flyer;
  const validity = f.datesEstimated ? "dates estimées" : validityLabel(f)?.text;
  return [
    // Le nom n'est répété que si le logo ne suffit pas (« Familiprix Santé » a le logo Familiprix).
    resolveHighResBannerLogo(group.merchant, null) && !hasExactBannerLogo(group.merchant) ? group.merchant : null,
    group.scheduledFlyers.length > 1 ? `${group.scheduledFlyers.length} cahiers` : null,
    validity,
  ]
    .filter(Boolean)
    .join(", ")
    .replace(/^./, (c) => c.toUpperCase());
}

function StarButton({ group, favorite, onToggle }: { group: MerchantGroup; favorite: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className="vt-star"
      aria-pressed={favorite}
      aria-label={favorite ? `Retirer ${group.merchant} de mes magasins favoris` : `Mettre ${group.merchant} dans mes magasins favoris`}
      onClick={onToggle}
    >
      <Star aria-hidden="true" />
    </button>
  );
}

function CoverImage({ flyer, eager }: { flyer: FlyerSummary; eager: boolean }) {
  const [failed, setFailed] = useState(false);
  if (!flyer.thumbnailUrl || failed) {
    return (
      <span className="vt-cover-blank">
        <MerchantLogo merchant={flyer.merchant} />
        <span>{formatQuebecFlyerTitle(flyer.name)}</span>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={flyer.thumbnailUrl}
      alt=""
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export interface GroupCardProps {
  group: MerchantGroup;
  favorite: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
  eager?: boolean;
}

export function CoverCard({ group, favorite, onOpen, onToggleFavorite, eager = false }: GroupCardProps) {
  const line = groupLine(group);
  return (
    <article className="vt-cover">
      <button type="button" className="vt-cover-image" onClick={onOpen} aria-label={`Ouvrir la circulaire ${group.merchant}. ${line}`}>
        <CoverImage flyer={group.primary.flyer} eager={eager} />
        {group.upcomingCount > 0 && !group.primary.schedule.isUpcoming && <span className="vt-cover-next">La prochaine est sortie</span>}
      </button>
      <div className="vt-cover-line">
        <MerchantLogo merchant={group.merchant} />
        <StarButton group={group} favorite={favorite} onToggle={onToggleFavorite} />
      </div>
      <p>{line}</p>
    </article>
  );
}

export function LogoTile({ group, favorite, onOpen, onToggleFavorite }: GroupCardProps) {
  return (
    <article className="vt-tile">
      <button type="button" onClick={onOpen} aria-label={`Ouvrir la circulaire ${group.merchant}`}>
        <MerchantLogo merchant={group.merchant} />
        <small>{groupLine(group)}</small>
      </button>
      <StarButton group={group} favorite={favorite} onToggle={onToggleFavorite} />
    </article>
  );
}

export function StoreRow({ group, favorite, onOpen, onToggleFavorite }: GroupCardProps) {
  return (
    <article className="vt-row">
      <button type="button" className="vt-row-open" onClick={onOpen}>
        <span className="vt-row-logo">
          <MerchantLogo merchant={group.merchant} />
        </span>
        <span className="vt-row-text">
          <b>{group.merchant}</b>
          <small>
            {[
              group.primary.schedule.kind === "regular_weekly"
                ? null
                : plainLabel(group.primary.schedule.kindLabel).replace(/\s*\(\d+ j\)$/, ""),
              group.scheduledFlyers.length > 1 ? `${group.scheduledFlyers.length} cahiers` : null,
              validityLabel(group.primary.flyer)?.text,
            ]
              .filter(Boolean)
              .join(", ")
              .replace(/^./, (c) => c.toUpperCase())}
          </small>
        </span>
        <ChevronRight className="vt-row-go" aria-hidden="true" />
      </button>
      <StarButton group={group} favorite={favorite} onToggle={onToggleFavorite} />
    </article>
  );
}

/** Un magasin a plusieurs cahiers : on choisit lequel ouvrir. */
export function FlyerPicker({ group, onClose, onOpenFlyer }: { group: MerchantGroup; onClose: () => void; onOpenFlyer: (flyer: FlyerSummary) => void }) {
  const sections = splitGroupForPicker(group);
  return (
    <VtSheet
      title={
        <>
          <MerchantLogo merchant={group.merchant} />
          {resolveHighResBannerLogo(group.merchant, null) && !hasExactBannerLogo(group.merchant) && (
            <span>{group.merchant}</span>
          )}
        </>
      }
      onClose={onClose}
    >
      {(
        [
          ["Cette semaine", sections.activeMain],
          ["La semaine prochaine", sections.upcoming],
          ["Cahiers spéciaux", sections.specials],
        ] as const
      )
        .filter(([, items]) => items.length > 0)
        .map(([heading, items]) => (
          <div key={heading} className="vt-pick">
            <h3>{heading}</h3>
            {items.map(({ flyer: f, schedule }) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFlyer(f);
                }}
              >
                <span className="vt-pick-image">
                  <CoverImage flyer={f} eager />
                </span>
                <span className="vt-row-text">
                  <b>{formatQuebecFlyerTitle(f.name)}</b>
                  <small>
                    {weekSentence(f.validFrom, f.validTo)}
                    {f.datesEstimated ? " (dates estimées)" : `, ${plural(schedule.durationDays, "jour")}`}
                  </small>
                  <small>Circulaire nº {f.id}</small>
                </span>
                <ChevronRight aria-hidden="true" />
              </button>
            ))}
          </div>
        ))}
    </VtSheet>
  );
}
