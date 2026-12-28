import { isMaskedAiApiKey } from "./ai-key";

/** Adresses et textes à copier pour brancher un assistant (Claude, ChatGPT, Cursor…) sur ce profil. */
export function aiConnectGuide(origin: string, apiKey: string | null | undefined) {
  // Audit 11 déc. (B2) : sur un appareil lié, le serveur ne renvoie que la clé masquée, inutilisable.
  const key = !apiKey || isMaskedAiApiKey(apiKey) ? "" : apiKey;
  const mcpUrl = `${origin}/api/mcp`;
  const openApiUrl = `${origin}/api/ai/openapi.json`;
  const restUrl = `${origin}/api/ai/execute`;
  const llmsUrl = `${origin}/llms.txt`;
  const mcpJson = JSON.stringify(
    {
      mcpServers: {
        circulaireqc: {
          type: "http",
          url: mcpUrl,
          headers: { Authorization: `Bearer ${key || "<TA_CLE_API_CIRCULAIREQC>"}` },
        },
      },
    },
    null,
    2
  );
  const claudeCommand = `claude mcp add --transport http circulaireqc "${mcpUrl}" --header "Authorization: Bearer ${key || "<TA_CLE_API>"}"`;
  const prompt = `Tu as un accès direct à mon compte CirculaireQC (circulaires d'épicerie du Québec, prix au 100g, listes d'épicerie, favoris, listes de magasins favoris et budget) sans passer par l'interface web.

- Serveur MCP (HTTP JSON-RPC 2.0) : ${mcpUrl}
- Passerelle REST : POST ${restUrl} (body: { "tool": "...", "arguments": { ... } })
- Schéma OpenAPI 3.1 : ${openApiUrl}
- Documentation IA : ${llmsUrl}
- En-tête d'authentification : Authorization: Bearer ${key || "<TA_CLE_API>"}

Commence par appeler \`get_profile\` pour connaître ma région, mes listes et mes favoris, puis dis-moi comment tu peux m'aider pour mon épicerie cette semaine !`;
  return { mcpUrl, openApiUrl, restUrl, llmsUrl, mcpJson, claudeCommand, prompt };
}

export type AiConnectionResult =
  | { ok: true; profile: { syncCode: string; postalCode: string; lists: number; stores: number } | null }
  | { ok: false; message: string };

interface McpProfileAnswer {
  result?: {
    isError?: boolean;
    structuredContent?: {
      data?: {
        profile?: { syncCode: string; postalCode: string; shoppingLists?: unknown[]; favoriteMerchants?: unknown[] };
      };
    };
    content?: Array<{ text?: string }>;
  };
  error?: { message?: string };
}

/** Ce que dit vraiment la réponse du serveur à l'essai de connexion. */
export function readAiConnection(answer: McpProfileAnswer): AiConnectionResult {
  if (answer.error) return { ok: false, message: answer.error.message || "Erreur JSON-RPC" };
  if (answer.result?.isError) {
    try {
      const parsed = JSON.parse(answer.result.content?.[0]?.text || "{}") as { error?: string };
      if (parsed.error) return { ok: false, message: parsed.error };
    } catch {
      // La réponse n'explique pas le refus.
    }
    return { ok: false, message: "Accès refusé" };
  }
  const p = answer.result?.structuredContent?.data?.profile;
  return {
    ok: true,
    profile: p
      ? {
          syncCode: p.syncCode,
          postalCode: p.postalCode,
          lists: p.shoppingLists?.length ?? 0,
          stores: p.favoriteMerchants?.length ?? 0,
        }
      : null,
  };
}

/** Essaie la clé pour vrai, comme le ferait l'assistant : lecture du profil seulement. */
export async function testAiConnection(apiKey: string): Promise<AiConnectionResult> {
  try {
    const res = await fetch("/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-Agent-Name": "Test CirculaireQC UI",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "get_profile", arguments: {} },
      }),
    });
    return readAiConnection((await res.json()) as McpProfileAnswer);
  } catch {
    return { ok: false, message: "Impossible de joindre /api/mcp pour le moment." };
  }
}
