"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";

/* ---------- Appearance: the same switch and storage key the portals use. ---------- */

const storageKey = "notch-appearance";
export type Appearance = "light" | "dark";

function subscribeAppearance(update: () => void) {
  function sync(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) {
      if (event.newValue === "light") document.documentElement.dataset.notchTheme = "light";
      else delete document.documentElement.dataset.notchTheme;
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

export function useAppearance(): [Appearance, (value: Appearance) => void] {
  const value = useSyncExternalStore(
    subscribeAppearance,
    () => (document.documentElement.dataset.notchTheme === "light" ? "light" : "dark"),
    () => "dark" as const,
  );
  const select = (next: Appearance) => {
    const root = document.documentElement;
    root.classList.add("nl-theme-shift");
    if (next === "light") root.dataset.notchTheme = "light";
    else delete root.dataset.notchTheme;
    try {
      if (next === "dark") localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, next);
    } catch { /* The appearance still applies for this visit. */ }
    window.dispatchEvent(new Event("notch-appearance-change"));
    window.setTimeout(() => root.classList.remove("nl-theme-shift"), 450);
  };
  return [value, select];
}

/* ---------- Reduced motion ---------- */

function subscribeMotion(update: () => void) {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

export function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/* ---------- Visibility ---------- */

/** True once the element has entered the viewport (and stays true). */
export function useInView<T extends Element>(options: { threshold?: number; rootMargin?: string; once?: boolean } = {}): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  const { threshold = 0.2, rootMargin = "0px", once = true } = options;
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setInView(true);
        if (once) observer.disconnect();
      } else if (!once) {
        setInView(false);
      }
    }, { threshold, rootMargin });
    observer.observe(node);
    return () => observer.disconnect();
  }, [threshold, rootMargin, once]);
  return [ref, inView];
}

/** Adds `is-in` to every `[data-reveal]` element inside the root as it enters the viewport. */
export function useRevealAll(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const container = root.current;
    if (!container) return;
    const items = Array.from(container.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (!("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("is-in"));
      return;
    }
    container.classList.add("nl--reveal");
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        }
      }
    }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    items.forEach((item) => observer.observe(item));
    // Elements mounted later (a language switch re-creates some lists) must be revealed too.
    const watcher = new MutationObserver(() => {
      container.querySelectorAll<HTMLElement>("[data-reveal]:not(.is-in)").forEach((item) => observer.observe(item));
    });
    watcher.observe(container, { childList: true, subtree: true });
    return () => { observer.disconnect(); watcher.disconnect(); };
  }, [root]);
}

/** Scroll progress (0 → 1) of an element through the viewport, written to a CSS variable. */
export function useScrollProgress(ref: RefObject<HTMLElement | null>, variable = "--p", start = 0.85, end = 0.25) {
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = node.getBoundingClientRect();
      const vh = window.innerHeight;
      const from = vh * start;
      const to = vh * end - rect.height;
      const progress = Math.min(1, Math.max(0, (from - rect.top) / (from - to)));
      node.style.setProperty(variable, progress.toFixed(4));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref, variable, start, end]);
}
