"use client";

import { useEffect, useState } from "react";
import { useGameStore } from "@/hooks/game/useGameStore";
import { applyThemeVars } from "@/lib/game/constants";
import { SetupScreen } from "@/components/game/SetupScreen";
import { GameScreen } from "@/components/game/GameScreen";
import { EditScreen } from "@/components/game/EditScreen";

export default function Home() {
  const phase = useGameStore((s) => s.phase);
  const config = useGameStore((s) => s.config);
  const hydrated = useGameStore((s) => s._hydrated);
  const [mounted, setMounted] = useState(false);

  const [currentView, setCurrentView] = useState<"setup" | "edit">("setup");

  // Evita hydration mismatch
  useEffect(() => {
    setMounted(true);
  }, []);

  // Applica il tema salvato in config su <html>
  useEffect(() => {
    if (!config || phase !== "playing") return;
    const themeId = config.themeId;
    document.documentElement.dataset.theme = themeId;
    applyThemeVars(themeId);
  }, [config?.themeId, phase]);

  if (!mounted || !hydrated) {
    return <SetupScreen onNavigateToEdit={() => setCurrentView("edit")} />;
  }

  if (currentView === "edit") {
    return (
      <EditScreen
        onBack={() => setCurrentView("setup")}
      />
    );
  }

  if (phase === "playing" && config) {
    return <GameScreen />;
  }

  return <SetupScreen onNavigateToEdit={() => setCurrentView("edit")} />;
}