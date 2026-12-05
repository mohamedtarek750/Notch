"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, GitBranch, RotateCcw, Send, WifiOff } from "lucide-react";
import { api, ApiError } from "@/services/api-client";
import type { GraphProposal } from "@/services/api-types";
import { apiErrorText } from "@/features/instructor/live/instructor-api";
import type { LiveCourse } from "@/features/instructor/live/session";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { GraphExplorer, type ReviewHandlers } from "./knowledge-graph/explorer";
import { useGraphCopy } from "./knowledge-graph/copy";
import type { EvidencePages } from "./knowledge-graph/evidence";
import { dirtyCount, edgeRows, initialReview, reviewPayload, setConceptRejected, setEdgeDecision, undecidedCount, type ReviewState } from "./knowledge-graph/model";
import { useOnline } from "./knowledge-graph/use-online";

/**
 * The latest knowledge proposal, drawn as a graph (IN4, D41, D42). Links are accepted and
 * published automatically, so the graph is read-only. Only when automatic publication failed
 * (`publish_error`: a cycle, a concept without evidence) does the screen show the reason and the
 * review controls; it then submits the complete keep set and the backend validates it again.
 */
type ReviewProps = { course: LiveCourse; evidencePages: EvidencePages };

export function ProposalReview({ proposal, ...props }: ReviewProps & { proposal?: GraphProposal | null }) {
  const { t } = useGraphCopy();
  if (!props.course.can_review) return <p className="text-sm text-muted-foreground">{t("reviewersOnly")}</p>;
  if (proposal === undefined) return <FetchProposalReview key={props.course.id} {...props} />;
  if (!proposal?.proposal_id || (!proposal.concepts.length && !proposal.edges.length)) {
    return <EmptyState icon={GitBranch} title={t("emptyProposal")} description={t("emptyProposalWhy")} />;
  }
  return <ProposalReviewForm key={proposal.proposal_id} proposal={proposal} {...props} />;
}

function FetchProposalReview({ course, ...props }: ReviewProps) {
  const { t } = useGraphCopy();
  const [proposal, setProposal] = useState<GraphProposal | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    api.proposal(course.id).then(value => {
      if (active) {
        setProposal({ ...value, concepts: value.concepts ?? [], edges: value.edges ?? [] });
        setError(null);
      }
    }).catch(e => { if (active) setError(e); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [course.id, version]);

  if (loading) return <p role="status" className="text-sm text-muted-foreground">{t("loadingProposal")}</p>;
  if (error) {
    return <ErrorState title={t("proposalError")} description={apiErrorText(error)} action={<Button size="sm" variant="outline" onClick={() => { setLoading(true); setVersion(v => v + 1); }}><RotateCcw aria-hidden="true" />{t("retry")}</Button>} />;
  }
  return <ProposalReview proposal={proposal} course={course} {...props} />;
}

function ProposalReviewForm({ course, proposal, evidencePages }: ReviewProps & { proposal: GraphProposal }) {
  const { lang, t } = useGraphCopy();
  const online = useOnline();
  const [initial, setInitial] = useState(() => initialReview(proposal));
  const [state, setState] = useState(initial);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const dirty = dirtyCount(initial, state);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const rows = useMemo(() => edgeRows(proposal, state, lang), [proposal, state, lang]);
  const layoutEdges = useMemo(() => proposal.edges.filter(e => e.kind === "prerequisite").map(e => ({ from: e.from_concept, to: e.to_concept })), [proposal]);

  const update = (next: (s: ReviewState) => ReviewState) => { setState(next); setMessage(""); setSubmitError(null); };
  const handlers: ReviewHandlers = {
    decide: (id, decision) => update(s => setEdgeDecision(s, id, decision)),
    retype: (id, type) => update(s => setEdgeDecision(s, id, s.edges[id]?.decision ?? "proposed", type)),
    undo: id => update(s => ({ ...s, edges: { ...s.edges, [id]: initial.edges[id] } })),
    changed: id => initial.edges[id]?.decision !== state.edges[id]?.decision || initial.edges[id]?.type !== state.edges[id]?.type,
    rejectConcept: (id, rejected) => update(s => setConceptRejected(s, id, rejected)),
    rejectedConcepts: state.rejectedConcepts,
    disabled: busy,
  };
  const undecided = undecidedCount(proposal, state);
  const blocked = proposal.publish_error ?? null;
  const needsSubmit = !!blocked && (dirty > 0 || (!proposal.edges.length && !submitted));

  async function submit() {
    if (!needsSubmit || busy || undecided || !online) return;
    setBusy(true); setSubmitError(null); setMessage("");
    try {
      await api.reviewEdges(course.id, reviewPayload(proposal, state));
      setInitial(state);
      setSubmitted(true);
      setMessage(t("saved"));
    } catch (e) { setSubmitError(e); } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      {!online ? <p role="status" className="flex items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning-ink"><WifiOff aria-hidden="true" className="size-4" />{t("offline")}</p> : null}
      {message ? <p role="status" className="rounded-lg bg-success-soft p-3 text-sm text-success-ink">{message}</p> : null}
      {blocked ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger-ink">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{t("publishBlocked")} <strong>{blocked}</strong></span>
        </div>
      ) : <p className="text-sm text-muted-foreground">{t("autoPublished")}</p>}
      {blocked ? <p className="text-sm text-muted-foreground">{t("conceptReviewScope")}</p> : null}
      <GraphExplorer concepts={proposal.concepts} edges={rows} layoutEdges={layoutEdges} evidencePages={evidencePages} mode={blocked ? "review" : "published"} review={blocked ? handlers : undefined} lang={lang} t={t} />
      {needsSubmit || submitError ? (
        <div role="region" aria-label={t("submit")} className="sticky bottom-4 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-ai bg-card p-3 shadow-lg">
          {dirty > 0 ? <p className="text-sm font-semibold text-foreground" data-testid="unsaved-count">{dirty} {t("unsaved")}</p> : null}
          {undecided ? <p className="text-sm text-muted-foreground">{undecided} {t("undecided")}</p> : null}
          {dirty > 0 && !submitted ? <p className="basis-full text-sm text-muted-foreground">{t("conceptReviewReplacement")}</p> : null}
          {submitError ? <p role="alert" className="flex basis-full items-start gap-2 text-sm text-danger-ink"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" /><span>{reviewErrorText(submitError, t("hierarchyCycle"))}</span></p> : null}
          <div className="ms-auto flex gap-2">
            <Button size="sm" variant="ghost" disabled={busy || !dirty} onClick={() => { setState(initial); setSubmitError(null); }}>
              <RotateCcw aria-hidden="true" />
              {t("discard")}
            </Button>
            <Button size="sm" disabled={busy || !!undecided || !online || !needsSubmit} onClick={submit}>
              <Send aria-hidden="true" />
              {busy ? t("submitting") : t("submit")}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** A hierarchy cycle has its own plain-language reason; other failures keep the shared wording. */
export function reviewErrorText(error: unknown, hierarchyCycle: string): string {
  const codes = error instanceof ApiError && error.details ? Object.values(error.details).flat() : [];
  return codes.includes("hierarchy_cycle") ? hierarchyCycle : apiErrorText(error);
}
