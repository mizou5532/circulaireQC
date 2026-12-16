import { NextResponse } from "next/server";
import { checkStorageHealth } from "@/lib/storage";

export const dynamic = "force-dynamic";

/**
 * Audit 16 déc. (5.A1) : la réponse publique est réduite à un statut minimal.
 * Avant : backend, présence des clés, état des tables et messages d'erreur Supabase bruts
 * étaient exposés à tout le monde (aide gratuite à la reconnaissance). Les détails restent
 * disponibles côté serveur (journal) via checkStorageHealth(), jamais dans la réponse.
 */
export async function GET() {
  const health = await checkStorageHealth();
  if (!health.tablesReady) {
    console.error("[API /health]", health.diagnostic);
  }
  return NextResponse.json(
    { ok: health.tablesReady },
    { status: health.tablesReady ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
