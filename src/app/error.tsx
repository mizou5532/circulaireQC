"use client";

import Link from "next/link";
import { useEffect } from "react";

/** V3.5 (P0-1) — Filet de sécurité de segment : jamais d'écran « This page couldn't load ». */
export default function AppError({
  error,
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  useEffect(() => {
    console.error("[CirculaireQC] Erreur de page", error);
  }, [error]);

  const again = () => {
    if (retry) retry();
    else if (reset) reset();
    else window.location.reload();
  };

  return (
    <main className="flex min-h-[60vh] items-center justify-center bg-[#F7F5F0] p-6">
      <div role="alert" className="max-w-md rounded-2xl border border-[#E5DFD3] bg-white p-6 text-center space-y-3">
        <div className="text-3xl" aria-hidden>
          🛒
        </div>
        <h1 className="text-base font-extrabold text-[#181C1A]">Oups, un petit pépin technique.</h1>
        <p className="text-sm text-[#535C57]">
          Tes listes et tes favoris sont sauvegardés. Réessaie : CirculaireQC va se recharger proprement.
        </p>
        <div className="flex justify-center gap-2">
          <button
            type="button"
            onClick={again}
            className="rounded-xl bg-[#114B3C] px-4 py-2 text-sm font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
          >
            Réessayer
          </button>
          <Link
            href="/"
            className="rounded-xl border border-[#E5DFD3] px-4 py-2 text-sm font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
          >
            Retour à l&apos;accueil
          </Link>
        </div>
      </div>
    </main>
  );
}
