import { NextRequest, NextResponse } from "next/server";
import { buildOpenApiSpec } from "@/lib/ai-tools";

export const dynamic = "force-dynamic";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: NextRequest) {
  const origin = request.nextUrl.origin;
  const spec = buildOpenApiSpec(origin);
  return NextResponse.json(spec, {
    headers: {
      ...CORS_HEADERS,
      "Cache-Control": "public, max-age=300",
    },
  });
}
