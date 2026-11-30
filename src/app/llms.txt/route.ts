import { NextRequest, NextResponse } from "next/server";
import { buildLlmsTxt } from "@/lib/ai-tools";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const text = buildLlmsTxt(request.nextUrl.origin);
  return new NextResponse(text, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
    },
  });
}
