"use client";

/** V3.5 (P0-1) — Dernier filet de sécurité (erreur dans le layout racine). */
export default function GlobalError({
  retry,
  reset,
}: {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}) {
  return (
    <html lang="fr-CA">
      <body style={{ margin: 0, background: "#F7F5F0", color: "#181C1A", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div
            role="alert"
            style={{ maxWidth: 420, background: "#fff", border: "1px solid #E5DFD3", borderRadius: 16, padding: 24, textAlign: "center" }}
          >
            <title>CirculaireQC — Erreur</title>
            <h1 style={{ fontSize: 18, fontWeight: 800, margin: "0 0 8px" }}>Oups, un petit pépin technique.</h1>
            <p style={{ fontSize: 14, color: "#535C57", margin: "0 0 16px" }}>
              Tes listes et tes favoris sont sauvegardés sur cet appareil.
            </p>
            <button
              type="button"
              onClick={() => (retry ? retry() : reset ? reset() : window.location.reload())}
              style={{ background: "#114B3C", color: "#fff", border: 0, borderRadius: 12, padding: "10px 18px", fontWeight: 800, cursor: "pointer" }}
            >
              Réessayer
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
