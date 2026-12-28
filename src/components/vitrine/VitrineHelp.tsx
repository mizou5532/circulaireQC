"use client";

/** Aide, style Vitrine : une question par ligne, la réponse au toucher. */
import { ExternalLink, X } from "lucide-react";
import { HELP_KEYS, HELP_TOPICS, PROBLEM_REPORT_URL } from "@/lib/help-topics";
import { VtLayer } from "./parts";
import "../../app/vitrine-list.css";
import "../../app/vitrine-help.css";

export function VitrineHelp({ onClose }: { onClose: () => void }) {
  return (
    <VtLayer label="Aide" className="vt-aid" onClose={onClose}>
      <header className="vt-layer-top">
        <button type="button" className="vt-round" onClick={onClose} aria-label="Fermer l’aide">
          <X aria-hidden="true" />
        </button>
      </header>
      <h1>Aide.</h1>
      <div className="vt-aid-list">
        {HELP_TOPICS.map((t, i) => (
          <details key={t.q} className="vt-fold" open={i === 0}>
            <summary>{t.q}</summary>
            {t.a.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </details>
        ))}
      </div>
      <section className="vt-aid-sec vt-aid-keys" aria-labelledby="vt-aid-keys">
        <h2 id="vt-aid-keys">Au clavier</h2>
        <dl>
          {HELP_KEYS.map((k) => (
            <div key={k.what}>
              <dt>{k.what}</dt>
              <dd>
                {k.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="vt-aid-sec" aria-labelledby="vt-aid-report">
        <h2 id="vt-aid-report">Quelque chose cloche ?</h2>
        <p>Écris-nous sur GitHub, la page où le site est construit. Un compte gratuit suffit.</p>
        <a className="vt-btn" href={PROBLEM_REPORT_URL} target="_blank" rel="noreferrer">
          Signaler un problème
          <ExternalLink aria-hidden="true" />
        </a>
      </section>
    </VtLayer>
  );
}
