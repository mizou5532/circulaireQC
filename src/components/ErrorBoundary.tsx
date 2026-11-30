"use client";

import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * V3.5 (P0-1) — Coupe-circuit React local.
 * Une exception dans un onglet ou un modal (ex. scanneur de codes-barres) n'affiche
 * plus « This page couldn't load » : seule la zone fautive est remplacée par un encadré
 * « Réessayer », le reste de l'application (listes, navigation) reste utilisable.
 */
interface ErrorBoundaryProps {
  children: ReactNode;
  /** Libellé humain de la zone protégée (ex. « Scanner code-barres »). */
  label?: string;
  /** Rendu compact (modal) : ajoute un bouton Fermer. */
  onClose?: () => void;
  /** Changer cette clé réinitialise automatiquement la zone (ex. changement d'onglet). */
  resetKey?: string | number;
}

interface ErrorBoundaryState {
  error: unknown;
  resetKey?: string | number;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<ErrorBoundaryState> {
    return { error: error ?? new Error("Erreur inconnue") };
  }

  static getDerivedStateFromProps(
    props: ErrorBoundaryProps,
    state: ErrorBoundaryState
  ): Partial<ErrorBoundaryState> | null {
    if (props.resetKey !== state.resetKey) {
      return { error: null, resetKey: props.resetKey };
    }
    return null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error(`[CirculaireQC] Erreur interceptée (${this.props.label ?? "zone"})`, error, info);
  }

  private retry = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;
    const { label, onClose } = this.props;
    const content = (
      <div
        role="alert"
        className="qc-card mx-auto my-6 max-w-md bg-white p-5 text-center space-y-3 border border-[#E5DFD3]"
      >
        <div className="text-2xl" aria-hidden>
          🛠️
        </div>
        <h2 className="text-sm font-extrabold text-[#181C1A]">
          Oups, {label ? `« ${label} »` : "cette section"} a rencontré un problème.
        </h2>
        <p className="text-xs text-[#535C57]">
          Le reste de CirculaireQC fonctionne toujours : ta liste et tes favoris sont intacts.
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={this.retry}
            className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0C392D] cursor-pointer"
          >
            Réessayer
          </button>
          {onClose && (
            <button
              type="button"
              onClick={() => {
                this.retry();
                onClose();
              }}
              className="rounded-xl border border-[#E5DFD3] bg-white px-4 py-2 text-xs font-bold text-[#181C1A] hover:bg-[#EFEAE0] cursor-pointer"
            >
              Fermer
            </button>
          )}
        </div>
      </div>
    );
    if (onClose) {
      return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
          {content}
        </div>
      );
    }
    return content;
  }
}
