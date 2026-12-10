import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { PwaRegister } from "@/components/PwaRegister";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  variable: "--font-jakarta",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  title: "CirculaireQC — Lecteur & Comparateur indépendant de circulaires d'épicerie au Québec",
  applicationName: "CirculaireQC",
  description:
    "Outil québécois gratuit et indépendant de consultation de circulaires publiques et de comparaison de prix d'épicerie au 100 g / lb (non affilié aux détaillants). Aucun compte, mot de passe ni paiement requis.",
  manifest: "/manifest.json",
  ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? {
        verification: {
          google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
        },
      }
    : {}),
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "CirculaireQC",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#114B3C",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

const APPEARANCE_BOOTSTRAP_SCRIPT = `
(function(){
  try {
    var raw = localStorage.getItem("circulaireqc_appearance_v1");
    if (!raw) return;
    var a = JSON.parse(raw);
    var root = document.documentElement;
    var surface = a.surface || "warm";
    var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    var effective = surface === "auto" ? (prefersDark ? "dark" : "warm") : surface;
    root.dataset.design = a.designStyle || "editorial";
    root.dataset.surface = effective;
    root.dataset.colorMode = (effective === "dark" || effective === "oled") ? "dark" : "light";
    root.dataset.accent = a.accent || "foret";
    if (a.density) root.dataset.density = a.density;
    if (a.cornerStyle) root.dataset.radius = a.cornerStyle;
    if (a.fontScale) root.dataset.fontScale = a.fontScale;
    if (a.reduceMotion) root.dataset.reduceMotion = "true";
  } catch(e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="fr-CA"
      data-design="editorial"
      suppressHydrationWarning
      className={`${jakarta.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-[#F7F5F0] text-[#181C1A] font-sans">
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
