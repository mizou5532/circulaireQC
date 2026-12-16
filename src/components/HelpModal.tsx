"use client";

import { createPortal } from "react-dom";
import { ExternalLink, LifeBuoy, X } from "lucide-react";

/**
 * Audit 16 déc. 2026 (4.D1) — Guide & aide : la porte d'aide avait disparu de partout
 * (menu « Plus » des deux modes de barre et feuille mobile). Cette modale la restaure :
 * une FAQ courte et un lien de signalement, atteignables depuis chaque mode.
 */
export const PROBLEM_REPORT_URL = "https://github.com/mizou5532/circulaireQC/issues";

const FAQ_ITEMS: Array<{ q: string; a: string }> = [
  {
    q: "D'où viennent les prix et les circulaires ?",
    a: "Des circulaires publiés par les bannières du Québec (via Flipp), relus et comparés au vrai prix unitaire ($/100 g, $/lb ou par unité) pour que deux formats différents restent comparables.",
  },
  {
    q: "Que veut dire « Semaine prochaine » ?",
    a: "Dans Circulaires : les circulaires dont les dates commencent la semaine prochaine. Dans Aubaines : la même chose, PLUS les spéciaux à jours limités à venir (ex. « samedi seulement ») — c'est écrit sur la pastille. Dans le Planificateur : les avant-premières trouvées pour les produits de ta liste.",
  },
  {
    q: "Le badge 🌙 Halal, ça veut dire quoi ?",
    a: "Le produit porte la mention halal dans son circulaire, ou il est vendu par une bannière dont les viandes (hors porc et alcool) sont halal, comme Adonis. Si tu tapes « halal » dans ta recherche, seuls les produits badgés sont affichés — même si tu remets ensuite le régime à « Tous ».",
  },
  {
    q: "Un prix a l'air faux, je fais quoi ?",
    a: "Utilise « Signaler un problème » ci-dessous : décris le produit, la bannière et ce qui cloche. Les prix affichés viennent des circulaires ; une erreur de la source peut arriver.",
  },
  {
    q: "Comment fonctionne le Planificateur ?",
    a: "Ajoute tes incontournables (poulet, lait, œufs…), puis lance le calcul : il compare les circulaires de la semaine et propose la tournée la moins chère. Si tu retires tous tes incontournables, la simulation disparaît — c'est normal, elle n'a plus de produits.",
  },
];

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

export function HelpModal({ open, onClose }: HelpModalProps) {
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Guide et aide"
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 space-y-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-extrabold text-[#181C1A]">
            <LifeBuoy className="h-5 w-5 text-[#114B3C]" />
            Guide &amp; aide
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer l'aide"
            className="rounded-lg p-1 text-[#535C57] hover:bg-[#EFEAE0] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          {FAQ_ITEMS.map((item) => (
            <div key={item.q} className="rounded-xl border border-[#EFEAE0] bg-[#FAF8F4] p-3">
              <div className="text-xs font-extrabold text-[#181C1A]">{item.q}</div>
              <p className="mt-1 text-xs leading-relaxed text-[#535C57]">{item.a}</p>
            </div>
          ))}
        </div>

        <a
          href={PROBLEM_REPORT_URL}
          target="_blank"
          rel="noreferrer"
          className="flex items-center justify-center gap-2 rounded-xl bg-[#114B3C] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#0C392D] transition"
        >
          Signaler un problème
          <ExternalLink className="h-4 w-4" />
        </a>
        <p className="text-center text-[11px] text-[#7F8782]">
          Le signalement s&apos;ouvre dans le suivi du projet (GitHub) : un compte gratuit suffit.
        </p>
      </div>
    </div>,
    document.body
  );
}
