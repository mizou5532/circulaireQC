import { useState, type Dispatch, type SetStateAction } from "react";

/**
 * Audit déc. 2026 (PERF-1) : état local qui part d'une valeur par défaut venue du profil et
 * repart de la nouvelle valeur quand ce réglage change. Les onglets restent maintenant en
 * mémoire : sans ceci, changer « Tri par défaut » ou la préférence Halal dans les Réglages
 * n'aurait plus d'effet sur un onglet déjà ouvert.
 */
export function useResettableState<T>(source: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(source);
  const [prevSource, setPrevSource] = useState<T>(source);
  if (!Object.is(prevSource, source)) {
    setPrevSource(source);
    setValue(source);
  }
  return [value, setValue];
}
