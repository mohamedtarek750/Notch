"use client";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, CheckCircle2, GitBranch, Inbox, ListChecks, RotateCcw } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { StatCard } from "@/components/learning/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, ApiError } from "@/services/api-client";
import { apiErrorText } from "@/features/instructor/live/instructor-api";
import { useGraphRelease } from "@/features/instructor/live/knowledge";
import type { LiveCourse } from "@/features/instructor/live/session";
import { useGraphCopy } from "./knowledge-graph/copy";
import type { EvidencePages } from "./knowledge-graph/evidence";
import { GraphExplorer, type ExplorerEdge } from "./knowledge-graph/explorer";
import { pickLabel } from "./knowledge-graph/model";

type BuildRow = { id: string; status: string; created_at?: string; documents?: { title?: string; role?: string; status?: string; proposal_id?: string | null; error_code?: string | null }[] };

export function PublishedKnowledgeTree({ course, evidencePages }: { course: LiveCourse; evidencePages: EvidencePages }) {
  const { lang, t } = useGraphCopy();
  const { graph, loading, error, refresh } = useGraphRelease(course.id);
  const [builds, setBuilds] = useState<BuildRow[] | null>(null);
  const [buildError, setBuildError] = useState<unknown>(null);
  useEffect(() => {
    if (!course.can_review) return;
    let active = true;
    api.builds(course.id).then(r => { if (active) setBuilds(((r as { items?: BuildRow[] })?.items) ?? []); }).catch(e => { if (active) setBuildError(e); });
    return () => { active = false; };
  }, [course.can_review, course.id]);

  const concepts = useMemo(() => graph?.concepts ?? [], [graph]);
  const rows = useMemo<ExplorerEdge[]>(() => {
    const labels = new Map(concepts.map(c => [c.id, pickLabel(c.label, lang, c.id)]));
    return (graph?.edges ?? []).map(e => ({
      id: `${e.from}->${e.to}:${e.type ?? "prerequisite"}`,
      from: e.from,
      to: e.to,
      fromLabel: labels.get(e.from) ?? e.from,
      toLabel: labels.get(e.to) ?? e.to,
      kind: e.type ?? "prerequisite",
      type: null,
      evidenceIds: e.evidence_ids ?? [],
    }));
  }, [graph, concepts, lang]);
  const layoutEdges = useMemo(() => rows.filter(r => r.kind === "prerequisite"), [rows]);

  const buildsCard = (
    <Card as="section" aria-labelledby="builds-heading" className="min-w-0">
      <CardHeader>
        <div>
          <CardTitle id="builds-heading">{t("builds")}</CardTitle>
          <CardDescription>{t("buildsHint")}</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="pt-0 sm:pt-0">
        {buildError ? <p role="alert" className="text-sm text-danger">{apiErrorText(buildError)}</p>
          : builds === null ? <p role="status" className="text-sm text-muted-foreground">{t("loadingBuilds")}</p>
          : !builds.length ? <EmptyState icon={Inbox} title={t("noBuilds")} description={t("noBuildsWhy")} />
          : (
            <ul className="grid gap-3 md:grid-cols-2" role="list">
              {builds.slice(0, 8).map(b => (
                <li key={b.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{b.created_at ? new Date(b.created_at).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" }) : b.id}</span>
                    <Badge tone={b.status === "completed" ? "success" : b.status === "failed" ? "danger" : "neutral"}>{b.status}</Badge>
                  </div>
                  <ul className="mt-2 space-y-1 text-xs text-muted-foreground" role="list">
                    {(b.documents ?? []).map((d, i) => (
                      <li key={i}>{d.title ?? "Document"} · {d.role === "umbrella" ? "reference" : "lecture"} · {d.status ?? ""}{d.proposal_id ? " · proposal ready" : ""}{d.error_code ? ` · ${d.error_code}` : ""}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
      </CardContent>
    </Card>
  );

  let body: React.ReactNode;
  if (loading) body = <p role="status" className="text-sm text-muted-foreground">{t("loadingGraph")}</p>;
  else if (error instanceof ApiError && error.status === 409) body = <EmptyState icon={GitBranch} title={t("notPublished")} description={t("notPublishedWhy")} />;
  else if (error) body = <ErrorState title={t("graphError")} description={apiErrorText(error)} action={<Button size="sm" variant="outline" onClick={refresh}><RotateCcw aria-hidden="true" />{t("retry")}</Button>} />;
  else if (!graph) body = <EmptyState icon={GitBranch} title={t("notPublished")} description={t("notPublishedWhy")} />;
  else {
    const prerequisites = rows.filter(r => r.kind === "prerequisite").length;
    body = (
      <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label={t("concepts")} value={concepts.length} icon={ListChecks} />
          <StatCard label={t("kindPrerequisite")} value={prerequisites} icon={GitBranch} />
          <StatCard label={t("kindOther")} value={rows.length - prerequisites} icon={ArrowLeftRight} />
          <StatCard label={t("release")} value={graph.release_id ? graph.release_id.slice(0, 8) : "—"} icon={CheckCircle2} accent="success" hint={graph.published_at ? new Date(graph.published_at).toLocaleString(lang === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium", timeStyle: "short" }) : t("published")} />
        </div>
        <Card as="section" aria-labelledby="graph-heading" className="min-w-0">
          <CardHeader>
            <div>
              <CardTitle id="graph-heading">{t("tabPublished")}</CardTitle>
              <CardDescription>{t("arrowHint")}</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {concepts.length
              ? <GraphExplorer concepts={concepts} edges={rows} layoutEdges={layoutEdges} evidencePages={evidencePages} mode="published" lang={lang} t={t} />
              : <EmptyState icon={GitBranch} title={t("emptyRelease")} />}
          </CardContent>
        </Card>
      </>
    );
  }

  return (
    <div className="space-y-6">
      {body}
      {course.can_review ? buildsCard : null}
    </div>
  );
}
