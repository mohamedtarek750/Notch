import type { Bilingual } from "./types";

/**
 * How one relationship type looks and behaves. To add a new type, add one
 * entry to RELATION_STYLES (and its colour token in knowledge-model.css);
 * the view, legend, layout and details panel all read from this registry.
 */
export type RelationStyle = {
  label: Bilingual;
  /** CSS colour, normally a token defined for light and dark mode. */
  color: string;
  /** SVG stroke-dasharray; undefined draws a solid line. */
  dash?: string;
  /** Directed links get an arrowhead at the `to` end. */
  directed: boolean;
  /** Directed links that also set the order of siblings in the layout. */
  layered: boolean;
  /** Details-panel headings: links coming in / going out of a node. */
  incoming: Bilingual;
  outgoing: Bilingual;
};

export const RELATION_STYLES: Record<string, RelationStyle> = {
  prerequisite: {
    label: { en: "Prerequisite", ar: "متطلب سابق" },
    color: "var(--km-prerequisite)",
    directed: true,
    layered: true,
    incoming: { en: "Prerequisites", ar: "المتطلبات السابقة" },
    outgoing: { en: "Dependents", ar: "المفاهيم المعتمدة عليه" },
  },
  related: {
    label: { en: "Related", ar: "مرتبط" },
    color: "var(--km-related)",
    dash: "10 7",
    directed: false,
    layered: false,
    incoming: { en: "Related", ar: "مفاهيم مرتبطة" },
    outgoing: { en: "Related", ar: "مفاهيم مرتبطة" },
  },
  optional_bridge: {
    label: { en: "Optional background", ar: "خلفية اختيارية" },
    color: "var(--km-bridge)",
    dash: "6 6",
    directed: true,
    layered: false,
    incoming: { en: "Optional background", ar: "خلفية اختيارية" },
    outgoing: { en: "Optional background for", ar: "خلفية اختيارية لـ" },
  },
  part_of: {
    label: { en: "Part of", ar: "جزء من" },
    color: "var(--km-part-of)",
    dash: "12 5 3 5",
    directed: true,
    layered: false,
    incoming: { en: "Parts", ar: "الأجزاء" },
    outgoing: { en: "Part of", ar: "جزء من" },
  },
  is_a: {
    label: { en: "Is a", ar: "نوع من" },
    color: "var(--km-is-a)",
    dash: "3 5",
    directed: true,
    layered: false,
    incoming: { en: "Kinds", ar: "الأنواع" },
    outgoing: { en: "Is a kind of", ar: "نوع من" },
  },
  used_in: {
    label: { en: "Used in", ar: "يُستخدم في" },
    color: "var(--km-used-in)",
    dash: "14 6",
    directed: true,
    layered: false,
    incoming: { en: "Uses", ar: "يستخدم" },
    outgoing: { en: "Used in", ar: "يُستخدم في" },
  },
  solves: {
    label: { en: "Solves", ar: "يحلّ" },
    color: "var(--km-solves)",
    dash: "8 4 2 4",
    directed: true,
    layered: false,
    incoming: { en: "Solved by", ar: "يُحلّ بواسطة" },
    outgoing: { en: "Solves", ar: "يحلّ" },
  },
};

/**
 * A type the registry does not know yet: drawn neutral and named by its raw key,
 * never as a prerequisite.
 */
export function fallbackStyle(type: string): RelationStyle {
  const label = { en: type, ar: type };
  return { label, color: "var(--km-other)", dash: "2 4", directed: true, layered: false, incoming: label, outgoing: label };
}

/**
 * The styles a model needs: registry entries for the types it uses (prerequisite is
 * always kept so the legend explains arrows), plus a neutral style for unknown types.
 */
export function stylesFor(types: Iterable<string>, registry: Record<string, RelationStyle> = RELATION_STYLES): Record<string, RelationStyle> {
  const used = new Set(types);
  used.add("prerequisite");
  const out: Record<string, RelationStyle> = {};
  for (const key of Object.keys(registry)) if (used.has(key)) out[key] = registry[key];
  for (const key of used) if (!out[key]) out[key] = fallbackStyle(key);
  return out;
}

/** Style for any link that ends on a reference node (outside the current scope). */
export const REFERENCE_STYLE = {
  label: { en: "External reference", ar: "مرجع خارجي" } satisfies Bilingual,
  color: "var(--km-reference)",
  dash: "2 7",
};

/** Parent-to-child lines of the hierarchy itself. */
export const HIERARCHY_STYLE = {
  label: { en: "Contains", ar: "يحتوي" } satisfies Bilingual,
  color: "var(--km-hierarchy)",
};

export type LegendItem = {
  key: string;
  label: Bilingual;
  color: string;
  dash?: string;
  arrow: boolean;
};

export function legendItems(styles: Record<string, RelationStyle> = RELATION_STYLES): LegendItem[] {
  return [
    ...Object.entries(styles).map(([key, s]) => ({ key, label: s.label, color: s.color, dash: s.dash, arrow: s.directed })),
    { key: "reference", label: REFERENCE_STYLE.label, color: REFERENCE_STYLE.color, dash: REFERENCE_STYLE.dash, arrow: true },
    { key: "hierarchy", label: HIERARCHY_STYLE.label, color: HIERARCHY_STYLE.color, arrow: false },
  ];
}
