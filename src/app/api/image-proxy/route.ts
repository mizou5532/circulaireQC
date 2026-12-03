import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Blocks private/internal/loopback hosts to prevent SSRF when proxying user-pasted image URLs.
 */
export function isSafePublicHttpsImageUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host.startsWith("0.") ||
      host === "[::1]" ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Proxies an external HTTPS product image so the browser can draw it onto an offscreen <canvas>
 * without CORS tainting or Referer hotlink blocks, converting it into a permanent self-contained
 * WebP/JPEG data URL stored inside the user's FavoriteProduct.
 */
export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url") ?? "";
  const safeUrl = isSafePublicHttpsImageUrl(rawUrl);
  if (!safeUrl) {
    return NextResponse.json(
      { error: "Adresse d'image HTTPS publique invalide." },
      { status: 400 }
    );
  }

  try {
    const upstream = await fetch(safeUrl.toString(), {
      headers: {
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        "User-Agent": "Mozilla/5.0 (compatible; CirculaireQC/4.2)",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(6000),
    });

    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Serveur distant indisponible (HTTP ${upstream.status}).` },
        { status: 502 }
      );
    }

    const contentType = (upstream.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.startsWith("image/")) {
      return NextResponse.json(
        { error: "Ce lien ne pointe pas directement vers un fichier image." },
        { status: 415 }
      );
    }

    const arrayBuf = await upstream.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json(
        { error: "Image trop volumineuse (max 5 Mo)." },
        { status: 413 }
      );
    }

    return new NextResponse(arrayBuf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Impossible de récupérer cette image distante." },
      { status: 502 }
    );
  }
}
