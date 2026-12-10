"use client";

import { useId, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { useShellCopy } from "./shell-copy";

const storageKey = "notch-appearance";
type Appearance = "light" | "dark";

function applyAppearance(value: string | null) {
  if (value === "light") {
    document.documentElement.dataset.notchTheme = value;
  } else {
    delete document.documentElement.dataset.notchTheme;
  }
}

function subscribe(update: () => void) {
  function sync(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      applyAppearance(event.newValue);
      update();
    }
  }
  window.addEventListener("storage", sync);
  window.addEventListener("notch-appearance-change", update);
  return () => {
    window.removeEventListener("storage", sync);
    window.removeEventListener("notch-appearance-change", update);
  };
}

export function selectAppearance(value: Appearance) {
  applyAppearance(value);
  try {
    if (value === "dark") localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, value);
  } catch { /* The selected appearance still applies for this visit. */ }
  window.dispatchEvent(new Event("notch-appearance-change"));
}

/** The current appearance ("dark" unless light was chosen), kept in sync across tabs. */
export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe,
    () => (document.documentElement.dataset.notchTheme === "light" ? "light" : "dark"),
    () => "dark",
  );
}

export function AppearanceControl() {
  const { text } = useShellCopy();
  const value = useAppearance();
  const tooltipId = useId();
  const next = value === "dark" ? "light" : "dark";
  return (
    <span className="group relative inline-flex shrink-0">
      <button
        type="button"
        title={text(next === "light" ? "Switch to light mode" : "Switch to dark mode")}
        aria-label={text(next === "light" ? "Switch to light mode" : "Switch to dark mode")}
        aria-describedby={tooltipId}
        aria-pressed={value === "dark"}
        onClick={() => selectAppearance(next)}
        className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted active:bg-muted/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
      >
        <span className="grid size-5 place-items-center">
          <Sun className={"col-start-1 row-start-1 size-5 transition duration-200 motion-reduce:transition-none " + (value === "dark" ? "rotate-0 scale-100 opacity-100" : "-rotate-45 scale-75 opacity-0")} aria-hidden="true" />
          <Moon className={"col-start-1 row-start-1 size-5 transition duration-200 motion-reduce:transition-none " + (value === "light" ? "rotate-0 scale-100 opacity-100" : "rotate-45 scale-75 opacity-0")} aria-hidden="true" />
        </span>
      </button>
      <span id={tooltipId} role="tooltip" className="pointer-events-none absolute end-0 top-full z-50 mt-2 w-max max-w-48 rounded-md border border-border bg-popover px-2.5 py-1.5 text-xs font-medium text-popover-foreground opacity-0 shadow-raised transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none">
        {text(next === "light" ? "Switch to light mode" : "Switch to dark mode")}
      </span>
    </span>
  );
}
