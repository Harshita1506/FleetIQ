import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { PageTransitionProvider } from "@/context/PageTransitionContext";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "FleetIQ — Fleet Operations & Logistics Intelligence",
  description:
    "Enterprise India multi-region fleet operations, geospatial analytics, predictive maintenance ML, and AI operations intelligence platform.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
        />
        <link
          rel="stylesheet"
          href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
          integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
          crossOrigin=""
        />
      </head>
      <body className="font-sans bg-surface-canvas text-white antialiased">
        <AuthProvider>
          <PageTransitionProvider>
            <AppShell>{children}</AppShell>
          </PageTransitionProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
