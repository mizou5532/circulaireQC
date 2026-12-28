import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Montrés dans Réglages, « À propos » : quand le site a été mis à jour, et quelle version du code.
  env: {
    SITE_BUILD_TIME: new Date().toISOString(),
    SITE_COMMIT: (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7),
  },
  images: {
    unoptimized: true,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), payment=(), geolocation=(), microphone=(), usb=()",
          },
          // Audit 16 déc. (5.A4) : HSTS (la plateforme peut aussi l'ajouter ; explicite ici).
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          // Audit 16 déc. (4.A2/5.A4) : CSP applicative volontairement compatible avec
          // l'app actuelle — Next injecte des scripts inline (script-src 'unsafe-inline'),
          // le scanneur de codes-barres compile du WebAssembly ('wasm-unsafe-eval',
          // n'autorise PAS eval() JavaScript), les images de circulaires viennent de CDN
          // https externes, les styles Tailwind sont inline. object-src/base-uri/
          // frame-ancestors ferment les vecteurs d'injection principaux sans casser l'app.
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "base-uri 'self'",
              "object-src 'none'",
              "frame-ancestors 'self'",
              "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https:",
              "media-src 'self' blob: https:",
              "font-src 'self' data:",
              "connect-src 'self' https: wss:",
              "worker-src 'self' blob:",
              "manifest-src 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
      {
        source: "/wasm/:path*.wasm",
        headers: [
          { key: "Content-Type", value: "application/wasm" },
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ];
  },
};

export default nextConfig;
