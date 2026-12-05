"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Clock, Link2, Presentation, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { COPY, LEVEL_NAMES, num, pick } from "./copy";
import { childrenOf, conceptDetails, conceptsUnder, courseDetails, lectureDetails, type ModelIndex } from "./model";
import { LEVEL_ICONS, cardTone } from "./node-card";
import type { RelationStyle } from "./relations";
import { courseNodeId } from "./real-data";
import type { Bilingual, HierarchyNode, Lang, WaitingConcept } from "./types";

type Props = {
  idx: ModelIndex;
  styles: Record<string, RelationStyle>;
  lang: Lang;
  item: HierarchyNode;
  /** The selected card is a reference (the item shown again outside its home). */
  reference: boolean;
  /** The item is the one whose level is open. */
  isFocus: boolean;
  /** Show the item on the graph: select it here or go to where it lives. */
  onReveal: (nodeId: string) => void;
  /** Open the item's own level. */
  onOpen: (nodeId: string) => void;
  /** Go to the item's home level with it selected. */
  onOrigin: (nodeId: string) => void;
  onClear?: () => void;
  /** Extracted concepts that are not published yet; shown for their course. */
  waiting?: WaitingConcept[];
};

const WAITING_LABEL: Record<WaitingConcept["status"], Bilingual> = {
  scoring: COPY.scoring,
  needs_approval: COPY.needsApproval,
  awaiting_publication: COPY.awaitingPublication,
};

const OPEN_LABEL: Record<HierarchyNode["level"], Bilingual> = {
  major: COPY.openCourses,
  course: COPY.openLectures,
  lecture: COPY.openConcepts,
  concept: COPY.openConcept,
};

export function DetailsPanel({ idx, styles, lang, item, reference, isFocus, onReveal, onOpen, onOrigin, onClear, waiting = [] }: Props) {
  const t = (b: Bilingual) => pick(b, lang);
  const fmt = (x: number) => num(x, lang);
  const Icon = LEVEL_ICONS[item.level];
  const tone = cardTone(item.level, reference);
  const arrow = lang === "ar" ? "←" : "→";
  const home = item.parentId ? idx.byId.get(item.parentId) : undefined;

  const chip = (n: HierarchyNode, extra?: ReactNode, asReference = false) => {
    const tn = cardTone(n.level, asReference);
    const NIcon = LEVEL_ICONS[n.level];
    return (
      <button
        type="button"
        onClick={() => onReveal(n.id)}
        className={cn("flex min-h-11 w-full items-center gap-2.5 rounded-xl border-2 px-3 py-2", asReference && "border-dashed", " text-start text-sm font-medium outline-none hover:brightness-[0.97] focus-visible:ring-2 focus-visible:ring-ring")}
        style={{ background: tn.background, borderColor: tn.borderColor, color: n.level === "major" ? "var(--km-major-ink)" : "var(--km-node-ink)" }}
      >
        <NIcon className="size-4 shrink-0" style={{ color: tn.iconColor }} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block">{t(n.name)}</span>
          {extra && <span className="block text-xs font-normal" style={{ color: "var(--km-node-sub)" }}>{extra}</span>}
        </span>
      </button>
    );
  };

  const list = (nodes: HierarchyNode[], extra?: (n: HierarchyNode) => ReactNode) =>
    nodes.length ? (
      <ul className="grid gap-2">
        {nodes.map((n) => (
          <li key={n.id}>{chip(n, extra?.(n))}</li>
        ))}
      </ul>
    ) : (
      <p className="text-sm text-muted-foreground">{t(COPY.none)}</p>
    );

  const where = (n: HierarchyNode) => {
    const parent = n.parentId ? idx.byId.get(n.parentId) : undefined;
    const grand = parent?.parentId ? idx.byId.get(parent.parentId) : undefined;
    return [parent, grand].filter(Boolean).map((p) => t(p!.name)).join(" · ");
  };

  const courseIds = new Set(
    item.level === "course" ? [item.id] : item.level === "major" ? childrenOf(idx, item.id).map((c) => c.id) : [],
  );
  const pending = waiting.filter((w) => courseIds.has(courseNodeId(w.courseId)));
  const waitingSection = pending.length ? (
    <Section title={`${t(COPY.waiting)} (${fmt(pending.length)})`}>
      <p className="mb-2 text-xs text-muted-foreground">{t(COPY.waitingNote)}</p>
      <ul className="grid gap-1.5">
        {pending.map((w) => (
          <li key={w.id} className="flex items-center gap-2 rounded-xl border border-dashed px-3 py-2 text-sm">
            <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1">{t(w.name)}</span>
            <span className="shrink-0 rounded-full bg-muted px-2 py-px text-[11px] font-semibold text-muted-foreground">{t(WAITING_LABEL[w.status])}</span>
          </li>
        ))}
      </ul>
    </Section>
  ) : null;

  let body: ReactNode = null;
  if (item.level === "major") {
    const courses = childrenOf(idx, item.id);
    body = (
      <>
        <Section title={t(COPY.courses)}>{list(courses, (c) => `${fmt(childrenOf(idx, c.id).length)} ${t(COPY.lectures)} · ${fmt(conceptsUnder(idx, c.id).length)} ${t(COPY.concepts)}`)}</Section>
        {waitingSection}
      </>
    );
  } else if (item.level === "course") {
    const d = courseDetails(idx, item.id, styles)!;
    body = (
      <>
        {d.major && <Section title={t(LEVEL_NAMES.major)}>{list([d.major])}</Section>}
        <Section title={t(COPY.lectures)}>{list(d.lectures, (l) => `${fmt(childrenOf(idx, l.id).length)} ${t(COPY.concepts)}`)}</Section>
        <Section title={t(COPY.crossCourse)}>
          {list(
            d.crossCourse.map((c) => c.node),
            (n) => {
              const c = d.crossCourse.find((x) => x.node.id === n.id)!;
              return `${fmt(c.incoming)} ${t(COPY.incoming)} · ${fmt(c.outgoing)} ${t(COPY.outgoing)} · ${c.types.map((ty) => t(styles[ty].label)).join(", ")}`;
            },
          )}
        </Section>
        {waitingSection}
      </>
    );
  } else if (item.level === "lecture") {
    const d = lectureDetails(idx, item.id, styles)!;
    body = (
      <>
        {d.course && <Section title={t(LEVEL_NAMES.course)}>{list([d.course])}</Section>}
        <Section title={t(COPY.concepts)}>{list(d.concepts)}</Section>
        <Section title={t(COPY.references)}>
          {d.references.length ? (
            <ul className="grid gap-2">
              {d.references.map((r) => (
                <li key={r.relation.id}>
                  {chip(
                    r.outside,
                    <>
                      {r.direction === "in" ? `${t(r.outside.name)} ${arrow} ${t(r.inside.name)}` : `${t(r.inside.name)} ${arrow} ${t(r.outside.name)}`}
                      {" · "}
                      {t(styles[r.relation.type].label)}
                      <span className="block">{where(r.outside)}</span>
                    </>,
                    true,
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t(COPY.none)}</p>
          )}
        </Section>
        <Section title={t(COPY.relatedLectures)}>
          {list(
            d.related.map((r) => r.node),
            (n) => {
              const r = d.related.find((x) => x.node.id === n.id)!;
              return `${fmt(r.incoming)} ${t(COPY.incoming)} · ${fmt(r.outgoing)} ${t(COPY.outgoing)} · ${where(n)}`;
            },
          )}
        </Section>
      </>
    );
  } else {
    const d = conceptDetails(idx, item.id, styles)!;
    body = (
      <>
        <dl className="grid gap-3 text-sm">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">{t(COPY.englishName)}</dt>
            <dd dir="ltr" className="text-start font-medium">{item.name.en}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-muted-foreground">{t(COPY.arabicName)}</dt>
            <dd dir="rtl" className="text-start font-medium">{item.name.ar}</dd>
          </div>
          {item.definition && (
            <div>
              <dt className="text-xs font-medium text-muted-foreground">{t(COPY.definition)}</dt>
              <dd className="leading-relaxed">{t(item.definition)}</dd>
            </div>
          )}
        </dl>
        {d.lecture && <Section title={t(LEVEL_NAMES.lecture)}>{list([d.lecture])}</Section>}
        {d.course && <Section title={t(LEVEL_NAMES.course)}>{list([d.course])}</Section>}
        {d.relations.flatMap((g) => {
          const style = styles[g.type];
          const sections = style.directed
            ? [
                { key: `${g.type}-in`, title: style.incoming, nodes: g.incoming },
                { key: `${g.type}-out`, title: style.outgoing, nodes: g.outgoing },
              ]
            : [{ key: g.type, title: style.incoming, nodes: g.outgoing }];
          return sections.map((s) => (
            <Section key={s.key} title={t(s.title)}>
              {list(s.nodes, where)}
            </Section>
          ));
        })}
      </>
    );
  }

  return (
    <aside aria-label={t(COPY.details)} className="flex h-full min-h-0 flex-col rounded-2xl border bg-card">
      <header className="flex items-start gap-3 border-b p-4">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl border-2", reference && "border-dashed")} style={{ background: tone.background, borderColor: tone.borderColor, color: tone.iconColor }}>
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold leading-tight">{t(item.name)}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            {t(LEVEL_NAMES[item.level])}
            {reference && (
              <span className="rounded-full px-1.5 py-px text-[11px] font-semibold" style={{ background: "var(--km-ref-icon-bg)", color: "var(--km-ref-icon)" }}>
                {t(COPY.reference)}
              </span>
            )}
          </p>
        </div>
        {onClear && (
          <button type="button" onClick={onClear} aria-label={t(COPY.closeDetails)} title={t(COPY.closeDetails)} className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring">
            <X className="size-5" aria-hidden="true" />
          </button>
        )}
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {item.level === "concept" || reference ? (
          <div
            className="flex items-start gap-2 rounded-xl border p-3 text-sm"
            style={reference ? { background: "var(--km-ref-bg)", borderColor: "var(--km-ref-border)" } : undefined}
          >
            <Link2 className="mt-0.5 size-4 shrink-0" style={{ color: reference ? "var(--km-ref-icon)" : undefined }} aria-hidden="true" />
            <p>
              {reference
                ? `${t(item.level === "concept" ? COPY.referenceNote : COPY.referenceItemNote)} ${home ? t(home.name) : ""}.`
                : t(COPY.ownConcept)}
            </p>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {reference && (
            <Button size="sm" onClick={() => onOrigin(item.id)}>
              <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
              {t(COPY.goToOrigin)}
            </Button>
          )}
          {!isFocus && (
            <Button size="sm" variant={reference ? "outline" : "default"} onClick={() => onOpen(item.id)}>
              {t(OPEN_LABEL[item.level])}
            </Button>
          )}
          {item.href && (
            <Button size="sm" variant="outline" asChild>
              <Link href={item.href}>
                <Presentation className="size-4" aria-hidden="true" />
                {t(COPY.lectureSlides)}
              </Link>
            </Button>
          )}
        </div>
        {body}
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-[color:var(--km-prerequisite)]">{title}</h3>
      {children}
    </section>
  );
}
