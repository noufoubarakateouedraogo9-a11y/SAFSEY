"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useApp } from "@/components/AppProvider";
import BottomNav from "@/components/BottomNav";
import SettingsPanel from "@/components/SettingsPanel";
import Dialog from "@/components/Dialog";

export default function AppFrame({ children }: { children: ReactNode }) {
  const { wide, settingsOpen, closeSettings } = useApp();
  const path = usePathname();
  const showSettings = settingsOpen && path !== "/settings";
  return (
    <div className={`app-frame ${wide && showSettings ? "with-settings" : ""} ${path === "/" ? "discover-page" : ""}`}>
      <BottomNav />
      <main className="app-shell">{children}</main>
      {showSettings && (wide ? (
        <aside className="settings-dock" aria-label="Préférences de l’application"><SettingsPanel /></aside>
      ) : (
        <Dialog variant="drawer" title="Paramètres" onClose={closeSettings}><SettingsPanel /></Dialog>
      ))}
    </div>
  );
}
