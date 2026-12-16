import { NextRequest, NextResponse } from "next/server";
import { authenticateAiRequest } from "@/lib/ai-auth";
import {
  AI_TOOLS,
  MCP_RESOURCES,
  executeAiTool,
  getAiToolDefinition,
  readMcpResource,
  toolCallRequiresWrite,
} from "@/lib/ai-tools";

export const dynamic = "force-dynamic";

const MCP_PROTOCOL_VERSION = "2025-03-26";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-API-Key, X-CirculaireQC-Key, X-Agent-Name, X-MCP-Client, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

function rpcOk(id: string | number | null, result: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, result };
}

function rpcErr(
  id: string | number | null,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

async function handleSingleRpc(
  req: NextRequest,
  msg: JsonRpcRequest
): Promise<JsonRpcResponse | null> {
  const isNotification = msg.id === undefined;
  const id = msg.id ?? null;
  const method = typeof msg.method === "string" ? msg.method : "";
  const params = msg.params && typeof msg.params === "object" ? msg.params : {};

  if (!method) {
    return isNotification ? null : rpcErr(id, -32600, "Requête JSON-RPC invalide : 'method' manquant.");
  }

  switch (method) {
    case "initialize": {
      const requestedVersion =
        typeof params.protocolVersion === "string" ? params.protocolVersion : MCP_PROTOCOL_VERSION;
      return rpcOk(id, {
        protocolVersion: requestedVersion || MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
        },
        serverInfo: {
          name: "circulaireqc-mcp",
          title: "CirculaireQC — Serveur MCP Épicerie Québec",
          version: "1.0.0",
        },
        instructions:
          "Connecté à CirculaireQC (circulaires d'épicerie du Québec, prix au 100g/lb, Statistique Canada QC, listes d'épicerie multi-listes, favoris, listes personnalisées de magasins, Imbattable et budget). Utilise `get_profile` pour connaître la région et les préférences de l'utilisateur, `search_deals` / `get_weekly_promos` / `analyze_product` pour trouver les meilleures aubaines, `bulk_add_to_shopping_list` pour bâtir une liste optimisée en 1 appel, et `manage_favorite_merchant` / `manage_favorite_product` / `manage_custom_store_filter` pour gérer les favoris.",
      });
    }

    case "notifications/initialized":
    case "notifications/cancelled": {
      return null;
    }

    case "ping": {
      return rpcOk(id, {});
    }

    case "tools/list": {
      return rpcOk(id, {
        tools: AI_TOOLS.map((t) => ({
          name: t.name,
          title: t.title,
          description: t.description,
          inputSchema: t.inputSchema,
          annotations: {
            title: t.title,
            readOnlyHint: !t.requiresWrite,
            destructiveHint: Boolean(t.destructive),
            idempotentHint: !t.requiresWrite,
            openWorldHint: t.category === "circulaires",
          },
        })),
      });
    }

    case "tools/call": {
      const toolName = typeof params.name === "string" ? params.name.trim() : "";
      const toolArgs =
        params.arguments && typeof params.arguments === "object"
          ? (params.arguments as Record<string, unknown>)
          : {};

      const def = getAiToolDefinition(toolName);
      if (!def) {
        return rpcErr(id, -32602, `Outil MCP inconnu : « ${toolName} ».`);
      }

      const requiresWrite = toolCallRequiresWrite(toolName, toolArgs);
      const auth = await authenticateAiRequest(req, requiresWrite);
      if (!auth.ok) {
        return rpcOk(id, {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify(
                { ok: false, status: auth.status, code: auth.code, error: auth.error },
                null,
                2
              ),
            },
          ],
        });
      }

      const execution = await executeAiTool(toolName, toolArgs, auth.profile, {
        agentName: auth.agentName,
      });

      if (!execution.ok) {
        return rpcOk(id, {
          isError: true,
          content: [
            {
              type: "text",
              text: JSON.stringify({ ok: false, tool: toolName, error: execution.error }, null, 2),
            },
          ],
        });
      }

      const payload = { ok: true, tool: toolName, data: execution.data };
      return rpcOk(id, {
        isError: false,
        structuredContent: payload,
        content: [
          {
            type: "text",
            text: JSON.stringify(payload, null, 2),
          },
        ],
      });
    }

    case "resources/list": {
      return rpcOk(id, { resources: MCP_RESOURCES });
    }

    case "resources/read": {
      const uri = typeof params.uri === "string" ? params.uri.trim() : "";
      if (!uri) {
        return rpcErr(id, -32602, "Paramètre 'uri' requis pour resources/read.");
      }

      const auth = await authenticateAiRequest(req, false);
      if (!auth.ok) {
        return rpcErr(id, auth.status === 401 ? -32001 : -32003, auth.error, {
          code: auth.code,
          status: auth.status,
        });
      }

      const res = await readMcpResource(uri, auth.profile);
      if (!res.ok) {
        return rpcErr(id, -32002, res.error);
      }

      return rpcOk(id, {
        contents: [
          {
            uri,
            mimeType: res.mimeType,
            text: res.text,
          },
        ],
      });
    }

    default:
      return isNotification
        ? null
        : rpcErr(id, -32601, `Méthode MCP non supportée : « ${method} ».`);
  }
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  return NextResponse.json(
    {
      name: "circulaireqc-mcp",
      protocol: "Model Context Protocol (Streamable HTTP / JSON-RPC 2.0)",
      protocolVersion: MCP_PROTOCOL_VERSION,
      status: "ready",
      endpoint: `${origin}/api/mcp`,
      openApiUrl: `${origin}/api/ai/openapi.json`,
      restGatewayUrl: `${origin}/api/ai/execute`,
      llmsTxtUrl: `${origin}/llms.txt`,
      authentication: "Authorization: Bearer cqc_<SYNC>_<secret> (ou X-API-Key — en-têtes uniquement, jamais en paramètre d'URL)",
      toolsCount: AI_TOOLS.length,
      resourcesCount: MCP_RESOURCES.length,
    },
    { headers: CORS_HEADERS }
  );
}

function isWriteRpcItem(item: JsonRpcRequest): boolean {
  if (item.method !== "tools/call") return false;
  const params = item.params && typeof item.params === "object" ? item.params : {};
  const toolName = typeof params.name === "string" ? params.name.trim() : "";
  const toolArgs =
    params.arguments && typeof params.arguments === "object"
      ? (params.arguments as Record<string, unknown>)
      : {};
  return toolName !== "" && toolCallRequiresWrite(toolName, toolArgs);
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as JsonRpcRequest | JsonRpcRequest[];

    if (Array.isArray(body)) {
      // Audit 16 déc. (5.A7) : un lot contenant des ÉCRITURES est traité en SÉQUENTIEL —
      // chaque écriture repart du profil sauvegardé par la précédente (avant : Promise.all,
      // chaque outil travaillait sur un instantané et la dernière écriture écrasait les
      // autres). Les lots en lecture seule restent parallèles.
      let responses: JsonRpcResponse[];
      if (body.some(isWriteRpcItem)) {
        responses = [];
        for (const item of body) {
          const r = await handleSingleRpc(request, item);
          if (r !== null) responses.push(r);
        }
      } else {
        responses = (
          await Promise.all(body.map((item) => handleSingleRpc(request, item)))
        ).filter((r): r is JsonRpcResponse => r !== null);
      }

      if (responses.length === 0) {
        return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
      }
      return NextResponse.json(responses, { headers: CORS_HEADERS });
    }

    if (!body || typeof body !== "object") {
      return NextResponse.json(rpcErr(null, -32600, "Corps JSON-RPC invalide."), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const response = await handleSingleRpc(request, body);
    if (response === null) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }

    return NextResponse.json(response, { headers: CORS_HEADERS });
  } catch (error) {
    console.error("[API /mcp POST]", error);
    return NextResponse.json(rpcErr(null, -32700, "JSON invalide dans la requête MCP."), {
      status: 400,
      headers: CORS_HEADERS,
    });
  }
}
