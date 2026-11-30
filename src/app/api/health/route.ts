import { NextResponse } from "next/server";
import { checkStorageHealth } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const health = await checkStorageHealth();
  return NextResponse.json(health);
}
