import { NextRequest, NextResponse } from "next/server";
import { authenticateAiRequest } from "@/lib/ai-auth";
import {
  AI_TOOLS,
  executeAiTool,
  getAiToolDefinition,
  toolCallRequiresWrite,
} from "@/lib/ai-tools";

export const dynamic = "force-dynamic";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, X-API-Key, X-CirculaireQC-Key, X-Agent-Name",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  return NextResponse.json(
    {
      service: "CirculaireQC AI Gateway",
      version: "1.0.0",
      mcpEndpoint: `${origin}/api/mcp`,
      openApiUrl: `${origin}/api/ai/openapi.json`,
      llmsTxtUrl: `${origin}/llms.txt`,
      executeEndpoint: `${origin}/api/ai/execute`,
      usage: {
        method: "POST",
        headers: {
          Authorization: "Bearer cqc_<CODE_SYNCHRO>_<secret>",
          "Content-Type": "application/json",
        },
        bodyExample: {
          tool: "bulk_add_to_shopping_list",
          arguments: {
            createListName: "Épicerie de la semaine",
            autoFindBestDeal: true,
            items: [{ name: "beurre" }, { name: "poitrine de poulet" }, { name: "fraises" }],
          },
        },
      },
      tools: AI_TOOLS.map((t) => ({
        name: t.name,
        category: t.category,
        requiresWrite: t.requiresWrite,
        title: t.title,
        description: t.description,
        endpoint: `${origin}/api/ai/tools/${t.name}`,
        inputSchema: t.inputSchema,
      })),
    },
    { headers: CORS_HEADERS }
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      tool?: string;
      arguments?: Record<string, unknown>;
      args?: Record<string, unknown>;
    };

    const toolName = typeof body?.tool === "string" ? body.tool.trim() : "";
    if (!toolName) {
      return NextResponse.json(
        {
          ok: false,
          error: "Champ 'tool' requis. Consulte GET /api/ai/execute pour les 24 outils disponibles.",
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const def = getAiToolDefinition(toolName);
    if (!def) {
      return NextResponse.json(
        { ok: false, error: `Outil IA inconnu : « ${toolName} ».` },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const toolArgs =
      (body.arguments && typeof body.arguments === "object" ? body.arguments : null) ??
      (body.args && typeof body.args === "object" ? body.args : {}) ??
      {};

    const requiresWrite = toolCallRequiresWrite(toolName, toolArgs);
    const auth = await authenticateAiRequest(request, requiresWrite);
    if (!auth.ok) {
      return NextResponse.json(
        { ok: false, code: auth.code, error: auth.error },
        { status: auth.status, headers: CORS_HEADERS }
      );
    }

    const result = await executeAiTool(toolName, toolArgs, auth.profile, {
      agentName: auth.agentName,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, tool: toolName, error: result.error },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    return NextResponse.json(
      { ok: true, tool: toolName, data: result.data },
      { headers: CORS_HEADERS }
    );
  } catch (error) {
    console.error("[API /ai/execute POST]", error);
    return NextResponse.json(
      { ok: false, error: "Corps JSON invalide ou erreur lors de l'exécution de l'outil IA." },
      { status: 400, headers: CORS_HEADERS }
    );
  }
}
