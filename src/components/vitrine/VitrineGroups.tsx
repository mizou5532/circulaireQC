"use client";

/** Groupes de magasins (« Proche de chez moi ») : le formulaire, et la fenêtre ouverte depuis Favoris. */
import { useMemo, useState, type FormEvent } from "react";
import { Pencil, Plus } from "lucide-react";
import { buildSelectableBanners } from "@/lib/dedupe";
import { merchantCanonicalKey } from "@/lib/product-matcher";
import type { CustomStoreFilter, FavoriteMerchant, FlyerSummary } from "@/lib/types";
import { VtChip, VtSheet } from "./parts";
import "../../app/vitrine-compare.css";

export function GroupForm({
  name,
  chosen,
  banners,
  submitLabel,
  onName,
  onToggle,
  onSubmit,
  onCancel,
  onDelete,
}: {
  name: string;
  chosen: string[];
  banners: string[];
  submitLabel: string;
  onName: (name: string) => void;
  onToggle: (merchant: string) => void;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const picked = new Set(chosen.map(merchantCanonicalKey));
  return (
    <form className="vt-group-form" onSubmit={onSubmit}>
      <label>
        Nom du groupe
        <span className="vt-field">
          <input type="text" required value={name} onChange={(e) => onName(e.target.value)} placeholder="Proche de chez moi" />
        </span>
      </label>
      <fieldset>
        <legend>Magasins à inclure{chosen.length > 0 ? ` (${chosen.length})` : ""}</legend>
        <div className="vt-group-stores">
          {banners.map((b) => (
            <VtChip key={b} pressed={picked.has(merchantCanonicalKey(b))} onClick={() => onToggle(b)}>
              {b}
            </VtChip>
          ))}
        </div>
      </fieldset>
      <div className="vt-group-buttons">
        <button type="submit" className="vt-btn vt-primary" disabled={!name.trim() || chosen.length === 0}>
          {submitLabel}
        </button>
        <button type="button" className="vt-btn" onClick={onCancel}>
          Annuler
        </button>
        {onDelete && (
          <button type="button" className="vt-link" onClick={onDelete}>
            Supprimer ce groupe
          </button>
        )}
      </div>
    </form>
  );
}

type Draft = { id: string | null; name: string; merchants: string[]; emoji: string; createdAt: string | null };

/** Voir, créer, modifier et supprimer ses groupes de magasins. */
export function StoreGroupsManager({
  groups,
  flyers,
  favoriteMerchants,
  onSave,
  onDelete,
  onClose,
}: {
  groups: CustomStoreFilter[];
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  onSave: (group: CustomStoreFilter) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const banners = useMemo(() => buildSelectableBanners(flyers, favoriteMerchants, []).map((b) => b.name), [flyers, favoriteMerchants]);

  if (draft) {
    const back = () => setDraft(null);
    // Un magasin déjà choisi reste visible même s'il n'a pas de circulaire cette semaine.
    const known = new Set(banners.map(merchantCanonicalKey));
    return (
      <VtSheet key="form" title={draft.id ? "Modifier le groupe" : "Nouveau groupe"} onClose={onClose}>
        <GroupForm
          name={draft.name}
          chosen={draft.merchants}
          banners={[...draft.merchants.filter((m) => !known.has(merchantCanonicalKey(m))), ...banners]}
          submitLabel={draft.id ? "Enregistrer" : "Créer le groupe"}
          onName={(name) => setDraft({ ...draft, name })}
          onToggle={(merchant) => {
            const key = merchantCanonicalKey(merchant);
            const without = draft.merchants.filter((m) => merchantCanonicalKey(m) !== key);
            setDraft({ ...draft, merchants: without.length < draft.merchants.length ? without : [...draft.merchants, merchant] });
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.name.trim() || draft.merchants.length === 0) return;
            onSave({
              id: draft.id ?? `preset-${Date.now()}`,
              name: draft.name.trim(),
              emoji: draft.emoji,
              merchants: draft.merchants,
              createdAt: draft.createdAt || new Date().toISOString(),
            });
            back();
          }}
          onCancel={back}
          onDelete={
            draft.id
              ? () => {
                  onDelete(draft.id!);
                  back();
                }
              : undefined
          }
        />
      </VtSheet>
    );
  }
  return (
    <VtSheet key="list" title="Mes groupes de magasins" onClose={onClose}>
      <p className="vt-compare-note">Garde ensemble les magasins où tu vas vraiment. Tu les retrouves dans Comparer.</p>
      <ul className="vt-groups">
        {groups.map((g) => (
          <li key={g.id}>
            <button type="button" className="vt-group-edit" onClick={() => setDraft({ ...g })}>
              <span>
                <b>
                  <span className="sr-only">Modifier </span>
                  {g.name}
                </b>
                <small>{g.merchants.join(", ")}</small>
              </span>
              <Pencil aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="vt-btn vt-primary"
        onClick={() =>
          setDraft({ id: null, name: "", emoji: "🏪", merchants: favoriteMerchants.map((m) => m.merchantName), createdAt: null })
        }
      >
        <Plus aria-hidden="true" />
        Créer un groupe
      </button>
    </VtSheet>
  );
}
