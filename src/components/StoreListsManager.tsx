"use client";

import { useMemo, useState } from "react";
import { Check, Pencil, Plus, Store, Trash2, X } from "lucide-react";
import { merchantCanonicalKey, canonicalizeQuebecMerchant } from "@/lib/product-matcher";
import type { CustomStoreFilter, FavoriteMerchant, FlyerSummary } from "@/lib/types";

/**
 * V3.5 (P1-M3) — « Mes listes de magasins favoris » directement dans Favoris & alertes
 * (création / modification / suppression), en plus du Comparateur et de l'API IA.
 * Les listes restent les mêmes `customStoreFilters` synchronisées (Supabase `extras_json`).
 */
const EMOJIS = ["🏪", "🚗", "🌙", "💰", "⭐", "🏠", "🥩", "🛒"];

interface StoreListsManagerProps {
  lists: CustomStoreFilter[];
  flyers: FlyerSummary[];
  favoriteMerchants: FavoriteMerchant[];
  onSave: (filter: CustomStoreFilter) => void;
  onDelete: (id: string) => void;
}

export function StoreListsManager({ lists, flyers, favoriteMerchants, onSave, onDelete }: StoreListsManagerProps) {
  const [editing, setEditing] = useState<CustomStoreFilter | null>(null);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🏪");
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const availableMerchants = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of favoriteMerchants) map.set(merchantCanonicalKey(m.merchantName), canonicalizeQuebecMerchant(m.merchantName));
    for (const f of flyers) {
      if (!f.isMajorQuebecGrocery) continue;
      const key = merchantCanonicalKey(f.merchant);
      if (!map.has(key)) map.set(key, canonicalizeQuebecMerchant(f.merchant));
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "fr-CA"));
  }, [flyers, favoriteMerchants]);

  const openEditor = (list: CustomStoreFilter | null) => {
    setConfirmDeleteId(null);
    if (list) {
      setEditing(list);
      setName(list.name);
      setEmoji(list.emoji);
      setSelected(list.merchants);
    } else {
      setEditing({ id: "", name: "", emoji: "🏪", merchants: [], createdAt: "" });
      setName("");
      setEmoji("🏪");
      setSelected(favoriteMerchants.map((m) => canonicalizeQuebecMerchant(m.merchantName)));
    }
  };

  const toggleMerchant = (m: string) =>
    setSelected((prev) =>
      prev.some((x) => merchantCanonicalKey(x) === merchantCanonicalKey(m))
        ? prev.filter((x) => merchantCanonicalKey(x) !== merchantCanonicalKey(m))
        : [...prev, m]
    );

  const save = () => {
    if (!editing || !name.trim() || selected.length === 0) return;
    onSave({
      id: editing.id || `preset-${Date.now()}`,
      name: name.trim(),
      emoji,
      merchants: selected,
      createdAt: editing.createdAt || new Date().toISOString(),
    });
    setEditing(null);
  };

  return (
    <section className="qc-card bg-white overflow-hidden" aria-labelledby="store-lists-title">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFEAE0] bg-[#FAF8F4] px-5 py-3">
        <div>
          <h2 id="store-lists-title" className="text-sm font-extrabold text-[#181C1A] flex items-center gap-2">
            <Store className="h-4 w-4 text-[#114B3C]" />
            Mes listes de magasins favoris ({lists.length})
          </h2>
          <p className="text-[11px] text-[#535C57]">
            Ex. « Ma tournée du samedi » : filtre le Comparateur sur ces bannières en 1 clic.
          </p>
        </div>
        <button
          type="button"
          onClick={() => openEditor(null)}
          className="inline-flex items-center gap-1 rounded-xl bg-[#114B3C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0C392D] cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          Nouvelle liste
        </button>
      </div>

      <div className="p-4 sm:p-5 space-y-3">
        {lists.length === 0 && !editing && (
          <p className="text-xs text-[#535C57]">
            Aucune liste de magasins pour l&apos;instant. Crée-en une pour comparer seulement tes
            épiceries habituelles.
          </p>
        )}

        {lists.map((l) => (
          <div key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5DFD3] bg-[#FAF8F4] px-3 py-2">
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#181C1A]">
                <span aria-hidden>{l.emoji}</span> {l.name}
              </div>
              <div className="text-[11px] text-[#535C57] truncate">{l.merchants.join(" · ")}</div>
            </div>
            {confirmDeleteId === l.id ? (
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="font-semibold text-[#D94E28]">Supprimer « {l.name} » ?</span>
                <button
                  type="button"
                  onClick={() => {
                    onDelete(l.id);
                    setConfirmDeleteId(null);
                  }}
                  className="rounded-lg bg-[#D94E28] px-2 py-1 font-bold text-white cursor-pointer"
                >
                  Oui, supprimer
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="rounded-lg border border-[#E5DFD3] bg-white px-2 py-1 font-bold cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEditor(l)}
                  aria-label={`Modifier la liste ${l.name}`}
                  className="rounded-lg p-1.5 text-[#535C57] hover:bg-white hover:text-[#114B3C] cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(l.id)}
                  aria-label={`Supprimer la liste ${l.name}`}
                  className="rounded-lg p-1.5 text-[#7F8782] hover:bg-[#FCECE7] hover:text-[#D94E28] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        ))}

        {editing && (
          <div className="rounded-2xl border border-[#114B3C]/30 bg-[#F3FAF7] p-3 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nom de la liste (ex. Ma tournée du samedi)"
                aria-label="Nom de la liste de magasins"
                className="flex-1 min-w-[180px] rounded-xl border border-[#D5CEC0] bg-white px-3 py-2 text-sm focus:border-[#114B3C] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1" role="group" aria-label="Emoji de la liste">
                {EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setEmoji(e)}
                    aria-pressed={emoji === e}
                    aria-label={`Emoji ${e}`}
                    className={`h-8 w-8 rounded-lg text-base cursor-pointer ${emoji === e ? "bg-[#114B3C]/15 ring-2 ring-[#114B3C]" : "bg-white border border-[#E5DFD3]"}`}
                  >
                    {e}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Bannières de la liste">
              {availableMerchants.map((m) => {
                const on = selected.some((x) => merchantCanonicalKey(x) === merchantCanonicalKey(m));
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleMerchant(m)}
                    aria-pressed={on}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                      on ? "border-[#114B3C] bg-[#114B3C] text-white" : "border-[#E5DFD3] bg-white text-[#535C57]"
                    }`}
                  >
                    {on && <Check className="h-3 w-3" />}
                    {m}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={save}
                disabled={!name.trim() || selected.length === 0}
                className="rounded-xl bg-[#114B3C] px-4 py-2 text-xs font-extrabold text-white disabled:opacity-40 cursor-pointer"
              >
                Enregistrer ({selected.length} bannière{selected.length > 1 ? "s" : ""})
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E5DFD3] bg-white px-4 py-2 text-xs font-bold cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Annuler
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
