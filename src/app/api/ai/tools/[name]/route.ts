import { NextRequest, NextResponse } from "next/server";
import { authenticateAiRequest } from "@/lib/ai-auth";
import { executeAiTool, getAiToolDefinition, toolCallRequiresWrite } from "@/lib/ai-tools";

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

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ name: string }> }
) {
  const { name } = await context.params;
  const def = getAiToolDefinition(name);
  if (!def) {
    return NextResponse.json(
      { ok: false, error: `Outil IA inconnu : « ${name} ».` },
      { status: 404, headers: CORS_HEADERS }
    );
  }
  return NextResponse.json({ ok: true, tool: def }, { headers: CORS_HEADERS });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ name: string }> }
) {
  const { name } = await context.params;
  const def = getAiToolDefinition(name);
  if (!def) {
    return NextResponse.json(
      { ok: false, error: `Outil IA inconnu : « ${name} ».` },
      { status: 404, headers: CORS_HEADERS }
    );
  }

  let toolArgs: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        toolArgs = parsed as Record<string, unknown>;
      }
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Corps JSON invalide pour cet outil IA." },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const requiresWrite = toolCallRequiresWrite(name, toolArgs);
  const auth = await authenticateAiRequest(request, requiresWrite);
  if (!auth.ok) {
    return NextResponse.json(
      { ok: false, code: auth.code, error: auth.error },
      { status: auth.status, headers: CORS_HEADERS }
    );
  }

  const result = await executeAiTool(name, toolArgs, auth.profile, {
    agentName: auth.agentName,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, tool: name, error: result.error },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  return NextResponse.json({ ok: true, tool: name, data: result.data }, { headers: CORS_HEADERS });
}
