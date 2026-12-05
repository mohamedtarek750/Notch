"use client";
import { useEffect, useMemo, useState } from "react";
import { GitBranch, RotateCcw } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ApiError, api } from "@/services/api-client";
import type { ConfidenceConcept, Course, Faculty, GraphRelease, Material } from "@/services/api-types";
import { COPY, pick } from "./copy";
import { KnowledgeModelView } from "./knowledge-model";
import { coursesModel, lectureFiles, majorOf, placeInMajor, type CourseSource, type MajorSource } from "./real-data";
import { SAMPLE_MODEL } from "./sample-data";
import type { Bilingual, Lang } from "./types";

type Source = "mine" | "sample";

/** Every page of a paged list. */
async function allPages<T>(read: (cursor?: string) => Promise<{ items: T[]; next_cursor: string | null }>) {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    items.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  return items;
}

/** A published graph, or null when the course has none yet (409 not_published). */
async function publishedGraph(courseId: string) {
  try {
    return await api.graph(courseId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return null;
    throw error;
  }
}

const lectureHref = (courseId: string) => (m: Material) =>
  `/instructor/semester/lectures/${encodeURIComponent(m.id)}?${new URLSearchParams({ course: courseId })}`;

/**
 * The Knowledge Model with a "My course / Sample" switch.
 * "My course" shows the course's major and every course of that major the instructor
 * can access, built only from their lectures, published graphs and concept statuses.
 * "Sample" is the simulated example. The two are never combined.
 */
export function CourseKnowledgeMap({
  course,
  lectures,
  confidence,
  courses = [],
  lang,
}: {
  course: { id: string; title: Bilingual };
  /** Lecture files in lecture-number order. */
  lectures: Material[];
  /** Concept statuses from the confidence overview; a new list reloads the graph. */
  confidence?: ConfidenceConcept[];
  /** The courses the instructor can access; only these are shown beside this course. */
  courses?: { id: string; title: Bilingual }[];
  lang: Lang;
}) {
  const t = (b: Bilingual) => pick(b, lang);
  const [source, setSource] = useState<Source>("mine");
  const [graph, setGraph] = useState<GraphRelease | null>(null);
  const [major, setMajor] = useState<MajorSource | undefined>(undefined);
  const [catalog, setCatalog] = useState<Course[]>([]);
  const [siblings, setSiblings] = useState<CourseSource[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  /** Bumped by Retry to read everything again. */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (source !== "mine") return;
    let current = true;
    publishedGraph(course.id).then(
      (value) => {
        if (!current) return;
        setGraph(value);
        setState("ready");
      },
      () => {
        if (current) setState("error");
      },
    );
    return () => {
      current = false;
    };
  }, [source, course.id, attempt, confidence]);

  // The course's major, from the catalog. A failed read only leaves the major out.
  useEffect(() => {
    if (source !== "mine") return;
    let current = true;
    Promise.all([allPages((cursor) => api.courses(cursor)), api.faculties()]).then(
      ([list, faculties]: [Course[], Faculty[]]) => {
        if (!current) return;
        setCatalog(list);
        setMajor(majorOf(list.find((c) => c.id === course.id)?.major_id, faculties));
      },
      () => {
        if (!current) return;
        setCatalog([]);
        setMajor(undefined);
      },
    );
    return () => {
      current = false;
    };
  }, [source, course.id, attempt]);

  // The other courses of the major that this instructor can access.
  const accessible = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const siblingIds = useMemo(
    () => (major ? catalog.filter((c) => c.major_id === major.id && c.id !== course.id && accessible.has(c.id)).map((c) => c.id) : []),
    [major, catalog, course.id, accessible],
  );
  const siblingKey = siblingIds.join(",");
  useEffect(() => {
    if (source !== "mine") return;
    let current = true;
    const ids = siblingKey ? siblingKey.split(",") : [];
    Promise.all(
      ids.map(async (id): Promise<CourseSource | null> => {
        try {
          const [materials, g, statuses] = await Promise.all([
            allPages((cursor) => api.materials(id, cursor)),
            publishedGraph(id),
            api.confidence(id).then((o) => o.concepts, () => undefined),
          ]);
          const entry = catalog.find((c) => c.id === id);
          return {
            course: { id, title: entry?.title ?? accessible.get(id)!.title },
            lectures: lectureFiles(materials),
            graph: g,
            confidence: statuses,
            lectureHref: lectureHref(id),
            prerequisites: entry?.prerequisites,
          };
        } catch {
          return null; // A course that cannot be read is left out, not shown half-loaded.
        }
      }),
    ).then((list) => {
      if (current) setSiblings(list.filter((x): x is CourseSource => x !== null));
    });
    return () => {
      current = false;
    };
  }, [source, siblingKey, attempt, catalog, accessible]);

  const retry = () => {
    setState("loading");
    setAttempt((n) => n + 1);
  };

  const model = useMemo(() => {
    const own: CourseSource = {
      course,
      lectures,
      graph,
      confidence,
      lectureHref: lectureHref(course.id),
      prerequisites: catalog.find((c) => c.id === course.id)?.prerequisites,
    };
    // Courses that come first in the major are listed first.
    const all = [...siblings, own].sort((a, b) => catalog.findIndex((c) => c.id === a.course.id) - catalog.findIndex((c) => c.id === b.course.id));
    return placeInMajor(coursesModel(major ? all : [own]), major);
  }, [course, lectures, graph, confidence, catalog, siblings, major]);

  const tab = (value: Source, label: Bilingual) => (
    <button
      type="button"
      role="radio"
      aria-checked={source === value}
      onClick={() => setSource(value)}
      className={cn(
        "min-h-10 rounded-lg px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
        source === value ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {t(label)}
    </button>
  );

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t(COPY.source)} className="inline-flex gap-1 rounded-xl border bg-muted/30 p-1">
        {tab("mine", COPY.myCourse)}
        {tab("sample", COPY.sample)}
      </div>
      {source === "sample" ? (
        <KnowledgeModelView key="sample" model={SAMPLE_MODEL} lang={lang} simulated />
      ) : state === "loading" ? (
        <div role="status" aria-label={t(COPY.loadingMap)} className="space-y-3">
          <Skeleton className="h-12" />
          <Skeleton className="h-[520px]" />
        </div>
      ) : state === "error" ? (
        <ErrorState
          title={t(COPY.mapError)}
          action={
            <Button size="sm" variant="outline" onClick={retry}>
              <RotateCcw aria-hidden="true" />
              {t(COPY.retry)}
            </Button>
          }
        />
      ) : (
        <>
          {!graph?.concepts?.length && !siblings.some((x) => x.graph?.concepts?.length) && <EmptyState icon={GitBranch} title={t(COPY.nothingPublished)} description={t(COPY.nothingPublishedNote)} />}
          <KnowledgeModelView key={`mine:${course.id}:${major?.id ?? ""}:${siblings.length}`} model={model} lang={lang} simulated={false} />
        </>
      )}
    </div>
  );
}
