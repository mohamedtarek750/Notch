"use client";

import { useEffect, useState } from "react";
import "katex/dist/katex.min.css";
import { mathSource } from "./math-source";

type Katex = typeof import("katex");
let loading: Promise<Katex> | null = null;
const loadKatex = () => (loading ??= import("katex").then(module => (module as unknown as { default?: Katex }).default ?? module));

/**
 * A formula rendered with KaTeX (loaded on first use, never trusted with links or HTML). Until it loads, or when the
 * text is not a formula or does not parse, the plain text is shown. Screen readers get the original text.
 */
export function MathText({ expression, className, display = false }: { expression: string; className?: string; display?: boolean }) {
  const source = mathSource(expression);
  const [html, setHtml] = useState<{ source: string; html: string | null } | null>(null);
  useEffect(() => {
    if (!source) return;
    let active = true;
    loadKatex().then(katex => {
      let rendered: string | null = null;
      try { rendered = katex.renderToString(source, { displayMode: display, throwOnError: true, output: "html", trust: false, strict: "ignore", maxSize: 20, maxExpand: 200 }); } catch { rendered = null; }
      if (active) setHtml({ source, html: rendered });
    }).catch(() => { if (active) setHtml({ source, html: null }); });
    return () => { active = false; };
  }, [source, display]);
  const rendered = html && html.source === source ? html.html : null;
  if (!rendered) return <span className={className} dir="ltr">{expression}</span>;
  return <span className={className} dir="ltr" role="math" aria-label={expression}>
    <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: rendered }} />
  </span>;
}
