import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import AppProvider from "@/components/AppProvider";
import AppFrame from "@/components/AppFrame";
import PwaRegister from "@/components/PwaRegister";
import { firstPaint } from "@/lib/theme";
import "@fontsource-variable/dm-sans";
import "./globals.css";
import "./frame.css";
import "./settings.css";
import "./feed.css";
import "./pages.css";
import "./onboarding.css";

export const metadata: Metadata = {
  title: "SAFSEY - Rencontres en Afrique de l’Ouest, centrale et Guinée",
  description: "Découvrez les profils et les stories de votre quartier au Burkina Faso, en Afrique de l’Ouest, en Afrique centrale et en Guinée.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "SAFSEY" },
  icons: { icon: "/icon-512.png", apple: "/icon-512.png" },
};

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: firstPaint }} /></head>
      <body>
        <AppProvider>
          <AppFrame>{children}</AppFrame>
          <PwaRegister />
        </AppProvider>
      </body>
    </html>
  );
}
