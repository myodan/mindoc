import { ScriptOnce } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import * as m from "~/paraglide/messages.js";

type Theme = "light" | "dark" | "system";
const storageKey = "mindoc-theme";
const preference = "(prefers-color-scheme: dark)";
const themeScript = `(()=>{let t;try{t=localStorage.getItem(${JSON.stringify(storageKey)})}catch{}const dark=t==='dark'||(t!=='light'&&matchMedia(${JSON.stringify(preference)}).matches);document.documentElement.classList.toggle('dark',dark);document.documentElement.style.colorScheme=dark?'dark':'light'})()`;
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("system");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored === "light" || stored === "dark" || stored === "system") setThemeState(stored);
    } catch {
      // The current tab can still switch themes when storage is unavailable.
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const media = matchMedia(preference);
    function apply() {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    }
    apply();
    if (theme !== "system") return;
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [ready, theme]);

  function setTheme(next: Theme) {
    setThemeState(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // The preference remains active for this tab.
    }
  }

  return (
    <ThemeContext value={{ theme, setTheme }}>
      <ScriptOnce>{themeScript}</ScriptOnce>
      {children}
    </ThemeContext>
  );
}

export function ThemePicker() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemePicker requires ThemeProvider");
  const { theme, setTheme } = context;
  const labels = {
    light: m.alder_sunrise_mole(),
    dark: m.cedar_moon_fox(),
    system: m.plum_sky_wren(),
  };

  return (
    <Select<Theme>
      value={theme}
      onValueChange={(value) => {
        if (value !== null) setTheme(value);
      }}
    >
      <SelectTrigger aria-label={m.mint_cloud_otter()}>
        <SelectValue>{labels[theme]}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" alignItemWithTrigger={false}>
        <SelectGroup>
          <SelectItem value="light">{labels.light}</SelectItem>
          <SelectItem value="dark">{labels.dark}</SelectItem>
          <SelectItem value="system">{labels.system}</SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
