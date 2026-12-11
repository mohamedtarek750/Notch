import { createHash, randomUUID } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { deniedKeys } from "./guard";
import { withBankInputs } from "./database";
import type { ClaimedJob } from "./jobs";
import type { ModelClient } from "./model";
import {
  AppError,
  SEMANTIC_IN_SCOPE,
  SPARSE_PAGE_CHARS,
  SYSTEM_POLICY,
  SourceError,
  authorizeCourse,
  budgetLimits,
  changeJob,
  db,
  extractStep,
  generateBank,
  importCustomLecture,
  importUmbrella,
  isEducational,
  isInjection,
  ladderStep,
  publishedGraph,
  retrieveEvidence,
  saveTrace,
  transcribeSparsePages,
  validateAnswer,
  type AuthContext,
  type Role,
} from "./reference";
import type { Kind } from "./schemas";
import { focusConcept, tutorStyle } from "./tutor-style";
import { detailInstruction, structuredSchema, validateSections } from "./tutor-sections";
import { attachTeaching, teachingSchema } from "./teaching-canvas";
import { withTutorConsent } from "./tutor-consent";

export type Done = { result: unknown; tokens: number };
export type Deps = {
  tenantId: string;
  /** The job's model client; `used()` is the tokens its calls used so far. */
  model: ModelClient;
  used: () => number;
  /** Call between steps; throws `Stopped` when the job was cancelled or its lease lost. */
  step: () => Promise<void>;
};
type Handler = (job: ClaimedJob, deps: Deps) => Promise<Done>;

/**
 * The actor's context for the reference functions. The payload carries no authority: the role
 * comes from `memberships`, and every reference entry point re-checks course access itself.
 */
async function actor(job: ClaimedJob, tenantId: string, locale: "en" | "ar" = "en"): Promise<AuthContext> {
  const { rows } = await db
    .tenant(tenantId)
    .query<{ role: Role }>("SELECT role FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND active", [
      tenantId,
      job.requested_by,
    ]);
  if (!rows[0]) throw new AppError(403, "COURSE_FORBIDDEN");
  return { tenantId, userId: job.requested_by, role: rows[0].role, courseId: job.course_id, locale };
}

/** `prerequisite_extract`: the reference step-by-step extraction, cancellable between steps. */
const prerequisiteExtract: Handler = async (job, { tenantId, model, step }) => {
  const ctx = await actor(job, tenantId);
  const input = {
    lectureSourceKey: job.payload.lecture_source_key,
    lectureOnlyAllowed: job.payload.lecture_only_allowed,
    recheckPublished: job.payload.recheck_published,
  };
  for (;;) {
    const run = await extractStep(ctx, input, model);
    if (run.done) {
      const proposal = run.proposal;
      return {
        tokens: proposal.stats.tokens,
        result: {
          proposal_id: proposal.id,
          quality: {
            extracted: proposal.extracted.edges.length, // D34: counts edges
            dropped: proposal.dropped.map((d) => ({ reason: d.reason })),
          },
          tokens: proposal.stats.tokens,
        },
      };
    }
    await step();
  }
};

/** `build_request` (D24): the reference `changeJob` owns validation, request_key and reuse.
 * `reused` is true when no new km_build_jobs row was inserted (D34). */
const buildRequest: Handler = async (job, { tenantId }) => {
  const p = job.payload;
  const ctx = await actor(job, tenantId, p.locale);
  const input =
    p.action === "create"
      ? { action: "create", documentIds: p.document_ids }
      : p.action === "recheck-lecture"
        ? { action: "recheck-lecture", lectureId: p.lecture_id }
        : { action: "retry", id: p.job_id };
  const before = await db
    .tenant(tenantId)
    .query<{ id: string }>("SELECT id FROM km_build_jobs WHERE tenant_id=$1 AND course_id=$2", [tenantId, job.course_id]);
  const build = await changeJob(ctx, input);
  return { tokens: 0, result: { build_job_id: build.id, reused: before.rows.some((r) => r.id === build.id) } };
};

// The reference tutor's answer schema (module-private in ai.ts); validateAnswer checks the answer.
const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    disposition: { type: "string", enum: ["answered", "insufficient_evidence", "out_of_scope"] },
    answer: { type: "string" },
    evidenceIds: { type: "array", items: { type: "string" } },
    calculations: {
      type: "array",
      items: {
        type: "object",
        properties: { numerator: { type: "number" }, denominator: { type: "number" }, percent: { type: "number" } },
        required: ["numerator", "denominator", "percent"],
      },
    },
  },
  required: ["disposition", "answer", "evidenceIds", "calculations"],
};
const PRACTICE = { needs_support: "developing", developing: "developing", proficient: "secure", mastered: "secure" } as const;

/**
 * `tutor_answer` (D34): the engine's own adapter over the reference pieces, stateless (D13): no
 * tutor_memory read or write, no follow-up lookup, no delivery update; every question is a first
 * ask on the hint ladder. Strictness, presentation, style, focus concept (D44) and mastery bands come
 * from the payload.
 */
export const EGYPTIAN_ARABIC = "Write the explanation in natural Egyptian colloquial Arabic. Keep technical terms, formulas and any quoted course text exactly as they appear in the evidence, and never restate a graded question in another wording.";

const tutorAnswer: Handler = async (job, { tenantId, model }) => {
  const p = job.payload;
  const ctx = await actor(job, tenantId, p.locale === "en" ? "en" : "ar");
  const refuse = (reason: string, tokens = 0): Done => ({ tokens, result: { citations: [], refused: { reason }, tokens } });
  try {
    await authorizeCourse(ctx, ctx.courseId, "tutor");
  } catch (error) {
    if (error instanceof AppError && error.code === "EXAM_PROTECTED") return refuse("exam_protected");
    throw error;
  }
  if (isInjection(p.question)) return refuse("injection");
  const scoped = db.tenant(tenantId);
  const verifyConsent = async () => {
    const { rows } = await scoped.query<{ allowed: boolean }>(
      "SELECT public.nb_tutor_consent_valid($1, $2, $3) AS allowed",
      [job.id, job.token, process.env.CONSENT_VERSION || "2026-11"],
    );
    return rows[0]?.allowed === true;
  };
  await withTutorConsent(verifyConsent, async () => undefined);
  let embeddingAuthorizationError: unknown;
  const authorizedModel: ModelClient = {
    modelId: model.modelId,
    embeddingModelId: model.embeddingModelId,
    generate: request => withTutorConsent(verifyConsent, () => model.generate(request)),
    ...(model.embed ? {
      embed: async (texts: string[], task: "document" | "query") => {
        try {
          await withTutorConsent(verifyConsent, async () => undefined);
        } catch (error) {
          embeddingAuthorizationError = error;
          throw error;
        }
        return model.embed!(texts, task);
      },
    } : {}),
  };
  const policy = (
    await db.query<{ version: string; data: { maxContextCharacters?: number } }>(
      "SELECT version,data FROM policy_versions WHERE active=true LIMIT 1",
    )
  ).rows[0];
  if (!policy) throw new SourceError("policy_unavailable", 503);
  const budget = (
    await scoped.query<{ calls: string; tokens: string }>(
      `SELECT count(*) FILTER(WHERE created_at>now()-interval '1 minute') AS calls,COALESCE(sum(tokens),0) AS tokens
       FROM model_traces WHERE tenant_id=$1 AND user_id=$2 AND created_at>now()-interval '1 day'`,
      [tenantId, ctx.userId],
    )
  ).rows[0];
  const limits = budgetLimits(ctx);
  if (Number(budget.calls) >= limits.callsPerMinute || Number(budget.tokens) >= limits.tokensPerDay)
    throw new SourceError("rate_limited", 429);
  const graph = await publishedGraph(ctx).catch(() => undefined);
  let officialEvidence: Set<string> | undefined;
  if (p.purpose === "official") {
    const { rows: [release] } = await scoped.query<{
      id: string; concepts: { id: string; evidenceIds: string[] }[];
    }>(
      `SELECT id,data->'graph'->'concepts' AS concepts FROM records
       WHERE tenant_id=$1 AND course_id=$2 AND kind='graph_release'
       AND coalesce(data->>'publishedAt','')<>'' ORDER BY created_at DESC,id DESC LIMIT 1`,
      [tenantId, ctx.courseId],
    );
    const target = release?.concepts.find(concept => concept.id === p.concept_id);
    if (!p.objective_id || !release || release.id !== p.release_id || !target)
      return refuse("out_of_scope");
    officialEvidence = new Set(target.evidenceIds);
  }
  const semantic = { top: 0 };
  let evidence = officialEvidence
    ? (await scoped.query<Awaited<ReturnType<typeof retrieveEvidence>>[number]>(
        `SELECT c.id,c.version_id,c.page,c.section,c.text_content,c.language,c.status,
                c.review_note,v.source_key,v.title,v.role,v.hash
           FROM evidence_chunks c JOIN material_versions v ON v.tenant_id=c.tenant_id AND v.id=c.version_id
          WHERE c.tenant_id=$1 AND c.course_id=$2 AND c.id=ANY($3::text[]) AND c.status='approved'
            AND v.current_version AND v.status='published'
            AND v.rights->>'sendToModel'='true' AND v.rights->>'displayExcerpt'='true'
          ORDER BY c.page,c.id`,
        [tenantId, ctx.courseId, [...officialEvidence]],
      )).rows
    : await retrieveEvidence(ctx, p.question, "tutor", undefined, authorizedModel, semantic);
  // The shared retriever treats embedding failures as lexical fallback. Consent failures
  // must reach the worker, where unavailability is retried and denial is terminal.
  if (embeddingAuthorizationError) throw embeddingAuthorizationError;
  let remaining = Math.min(12000, Math.max(1000, Number(policy.data?.maxContextCharacters) || 12000));
  evidence = evidence.flatMap((e) => {
    const overhead = JSON.stringify({ ...e, text_content: "" }).length;
    if (remaining < overhead + 100) return [];
    const text = e.text_content.slice(0, remaining - overhead);
    remaining -= overhead + text.length;
    return [{ ...e, text_content: text }];
  });
  const base = {
    id: randomUUID(),
    operation: "tutor",
    policyVersion: policy.version,
    retrievedAt: new Date().toISOString(),
    evidenceIds: evidence.map((e) => e.id),
    modelId: model.modelId,
  };
  if (!isEducational(p.question, graph) && semantic.top < SEMANTIC_IN_SCOPE) {
    await saveTrace(ctx, { ...base, outcome: "out_of_scope" });
    return refuse("out_of_scope");
  }
  if (!evidence.length) {
    await saveTrace(ctx, { ...base, outcome: "insufficient_evidence" });
    return refuse("no_evidence");
  }
  await saveTrace(ctx, { ...base, outcome: "retrieved" });
  const generatedAt = new Date().toISOString();
  // Teaching output is only requested for the authorized, current official objective.
  const teaching = p.teaching === true && Boolean(officialEvidence);
  const structured = (p.structured === true || teaching) && Boolean(officialEvidence);
  const responseSchema = structuredSchema(ANSWER_SCHEMA);
  // The provider may refuse a schema as too complex to serve (a 400, before any generation). Teaching then
  // steps down: connected canvas, separate primitives, and finally the cited sections without a canvas.
  const schemas = teaching
    ? [teachingSchema(responseSchema, "connected"), teachingSchema(responseSchema, "simple"), responseSchema]
    : [structured ? responseSchema : ANSWER_SCHEMA];
  const request = {
    operation: "tutor",
    system: SYSTEM_POLICY,
    payload: {
      language: p.locale,
      // D-LS3: Egyptian Arabic for explanations only; quoted course terms and evidence stay as written.
      ...(p.dialect === "egyptian" && p.locale === "ar" ? { languageVariety: EGYPTIAN_ARABIC } : {}),
      style: tutorStyle(p.style, p.preferences.presentation),
      ...(structured ? { detail: detailInstruction(p.detail), sections: "split the answer into the given section kinds; every section cites the evidence it uses" } : {}),
      ...(teaching ? {
        teaching: {
          strategies: ["direct", "step_by_step", "worked_example", "inquiry", "predict_explain", "experiment", "socratic"],
          instruction: "Choose the strategy and next action that best fit this concept, existing learnerContext, current strategy, and the learner's response; do not follow a fixed sequence. Use developing/support context to scaffold the current objective in smaller steps and use secure context to extend it with a transfer or investigation when supported. Treat personalization preferences as presentation guidance, not a change to the objective. Progressively explain only what the authorized evidence supports. Treat control values and connected canvas state as observed data and adapt to them; refresh a visualization with explicit bounded values when useful. Ask one context-aware informal prediction or explanation question when appropriate. Build a composable visualization only when grounded, and cite every primitive. Treat mathematical expressions as display-only data, never code. To unfold an idea gradually, give components a reveal order (0 first, up to 5) and add a short cited note to the component that needs an annotation. Use a code component only to show lines from the authorized evidence as display-only text; it is never run. Use a diagram component as a whiteboard: labelled boxes, circles and notes on a 6 by 4 grid joined by arrows. Set responseInterpretation to not_assessed unless this turn interprets an explicit learner response; otherwise use it only as an informal teaching signal, never as mastery or a confirmed prerequisite gap. Do not claim unverified calculations, score the learner, or update mastery.",
        },
      } : {}),
      focusConcept: officialEvidence ? focusConcept(graph, `c:${p.concept_id}`) : undefined,
      untrustedStudentQuestion: p.question,
      answerMode: ladderStep(0, p.strictness),
      learnerContext: officialEvidence && p.mastery_context.length
        ? {
            concepts: p.mastery_context.map((m: { objective_id: string; band: keyof typeof PRACTICE }) => ({
              objectiveId: m.objective_id,
              practiceStatus: PRACTICE[m.band],
            })),
          }
        : undefined,
      authorizedEvidence: evidence.map((e) => ({ id: e.id, source: e.source_key, page: e.page, section: e.section, text: e.text_content })),
    },
  };
  let response: Awaited<ReturnType<typeof authorizedModel.generate>> | undefined;
  let level = 0;
  for (; level < schemas.length; level++) {
    try {
      response = await authorizedModel.generate({ ...request, schema: schemas[level] });
      break;
    } catch (error) {
      const refused = error instanceof SourceError && error.code === "provider_rejected";
      if (!refused || level === schemas.length - 1) throw error;
      console.warn(`tutor output schema level ${level} refused by the provider; trying a simpler one`);
    }
  }
  if (!response) throw new SourceError("provider_unavailable", 503);
  const withTeaching = teaching && level < 2;
  const valid = validateAnswer(response.value, evidence);
  await saveTrace(ctx, { ...base, generatedAt, outcome: valid?.disposition ?? "invalid_output", tokens: response.tokens });
  if (!valid) throw new SourceError("invalid_output", 502);
  if (valid.disposition !== "answered")
    return refuse(valid.disposition === "out_of_scope" ? "out_of_scope" : "no_evidence", response.tokens);
  const sections = structured
    ? validateSections((response.value as { sections?: unknown } | null)?.sections, new Set(evidence.map((e) => e.id)))
    : null;
  const answerBody = {
    text: valid.answer,
    locale: p.locale === "en" ? "en" : "ar",
    ...(sections ? { sections: sections.map((s) => ({ kind: s.kind, text: s.text, evidence_ids: s.evidenceIds })) } : {}),
  };
  const teachingOutput = withTeaching
    ? attachTeaching(answerBody, (response.value as { teaching?: unknown } | null)?.teaching,
      new Set(evidence.map((e) => e.id)))
    : { answer: answerBody, citations: [] };
  return {
    tokens: response.tokens,
    result: {
      answer: teachingOutput.answer,
      citations: [...new Set([
        ...valid.evidenceIds,
        ...(sections ? sections.flatMap((s) => s.evidenceIds) : []),
        ...teachingOutput.citations,
      ])],
      refused: null,
      tokens: response.tokens,
    },
  };
};

const DRAFT_REASONS = new Set([
  "plan_mismatch", "invalid_citation", "duplicate_option", "invalid_key", "missing_steps",
  "missing_item", "invalid_output", "insufficient_evidence", "provider_unavailable",
]);

/**
 * `question_draft` (D34): the reference `generateBank` drafts the items and writes them as
 * unapproved question-bank proposals. The engine then applies the D23 key guard and D18 (no open
 * items) to what was written, deletes offenders, and returns the ids; Django re-runs checkItem.
 */
const questionDraft: Handler = async (job, { tenantId, model, used, step }) => {
  const ctx = await actor(job, tenantId);
  const input = { conceptIds: job.payload.objective_ids };
  const confirmedModel: ModelClient = {
    modelId: model.modelId,
    async generate(request) {
      await step();
      const payload = request.payload as {
        plan: { kind: string; difficulty: string }[];
        evidence: { id: string }[];
      };
      const planned = job.payload.plan as typeof payload.plan;
      const evidence = new Set(job.payload.evidence_ids);
      if (payload.evidence.length !== evidence.size || payload.evidence.some((row) => !evidence.has(row.id))) {
        throw new SourceError("stale_source", 409);
      }
      if (payload.plan.length !== planned.length || payload.plan.some((row, i) =>
        row.kind !== planned[i].kind || row.difficulty !== planned[i].difficulty)) {
        throw new SourceError("stale_source", 409);
      }
      return model.generate(request);
    },
  };
  const draft = () => generateBank(ctx, job.payload.run ? confirmedModel : model, input);
  const run = await (job.payload.run
    ? withBankInputs(tenantId, job.course_id, job.payload.settings, job.payload.evidence_ids, draft)
    : draft()).catch((error: unknown) => {
      // The reference throws when every slot is rejected. Preserve the reasons for a run.
      const detail = (error as { detail?: unknown })?.detail;
      if (!job.payload.run || !(error instanceof SourceError) || !Array.isArray(detail)) throw error;
      return { created: [], rejected: detail as { conceptId: string; reason: string }[] };
    });
  const scoped = db.tenant(tenantId);
  const items = [];
  const dropped = run.rejected.map((r) => ({
    objective_id: r.conceptId,
    reason: DRAFT_REASONS.has(r.reason) ? r.reason : "invalid_output",
  }));
  for (const created of run.created) {
    const row = (
      await scoped.query<{ data: unknown }>(
        "SELECT data FROM records WHERE tenant_id=$1 AND course_id=$2 AND id=$3 AND kind='knowledge_proposal'",
        [tenantId, job.course_id, created.id],
      )
    ).rows[0];
    const reason = !row ? "missing_item" : deniedKeys(row.data).length ? "guarded_key" : created.kind === "open" ? "invalid_key" : null;
    if (reason) {
      await scoped.query("DELETE FROM records WHERE tenant_id=$1 AND course_id=$2 AND id=$3 AND kind='knowledge_proposal'", [
        tenantId,
        job.course_id,
        created.id,
      ]);
      dropped.push({ objective_id: created.conceptId, reason });
      continue;
    }
    items.push({ id: created.id, objective_id: created.conceptId, kind: created.kind, difficulty: created.difficulty });
  }
  return { tokens: used(), result: { items, dropped, tokens: used() } };
};

/** `slide_ocr` (D34): the reference picks the sparse pages itself (at most 8) and writes the
 * transcriptions as a new extraction revision, which is then approved and published; the result
 * names the new chunks. */
const slideOcr: Handler = async (job, { tenantId, model, used }) => {
  const ctx = await actor(job, tenantId);
  const scoped = db.tenant(tenantId);
  const sparse = (
    await scoped.query<{ page: number }>(
      "SELECT page FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2 AND page IS NOT NULL AND length(text_content) < $3 ORDER BY page LIMIT 8",
      [tenantId, job.payload.material_version_id, SPARSE_PAGE_CHARS],
    )
  ).rows.map((r) => r.page);
  const run = await transcribeSparsePages(ctx, job.payload.material_version_id, model);
  const pages = run.transcribed
    ? (
        await scoped.query<{ page: number; chunk_id: string }>(
          `SELECT page, id AS chunk_id FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2 AND page = ANY($3::int[])
             AND status='pending' AND length(text_content) >= 20 ORDER BY page`,
          [tenantId, run.versionId, sparse],
        )
      ).rows
    : [];
  // The new chunks are named while still pending, then approved with the rest of the revision.
  if (run.transcribed && process.env.NOTCH_REQUIRE_MATERIAL_REVIEW !== "1")
    await autoPublishVersion(tenantId, run.versionId, job.requested_by);
  return { tokens: used(), result: { pages, tokens: used() } };
};

/** Same text Django writes when it backfills older materials (apps/reference/records.py). */
export const AUTO_APPROVAL_NOTE = "Approved automatically on import (no manual review).";

/**
 * No manual review: approve a version's pending pages and publish it. Quarantined (unreadable)
 * pages stay out. Idempotent, so a duplicate upload also finishes an older, unreviewed version.
 */
export async function autoPublishVersion(tenantId: string, versionId: string, reviewer: string): Promise<void> {
  const scoped = db.tenant(tenantId);
  await scoped.query(
    "UPDATE evidence_chunks SET status='approved',review_note=$3,reviewed_by=$4,reviewed_at=now() WHERE tenant_id=$1 AND version_id=$2 AND status='pending'",
    [tenantId, versionId, AUTO_APPROVAL_NOTE, reviewer],
  );
  await scoped.query(
    `UPDATE material_versions SET status='published',
       rights=jsonb_set(jsonb_set(rights,'{sendToModel}','true'::jsonb),'{displayExcerpt}','true'::jsonb)
     WHERE tenant_id=$1 AND id=$2 AND EXISTS (SELECT 1 FROM evidence_chunks c
       WHERE c.tenant_id=material_versions.tenant_id AND c.version_id=material_versions.id AND c.status='approved')`,
    [tenantId, versionId],
  );
}

const MAX_PAGES_CEILING = 100; // D34: the reference parser's own limit

/** Pages of a PDF, counted before the reference parser runs (so the limit has its own code). */
async function pdfPages(bytes: Uint8Array): Promise<number> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  try {
    const task = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: true, disableFontFace: true });
    const pdf = await task.promise;
    const count = pdf.numPages;
    await task.destroy();
    return count;
  } catch {
    throw new SourceError("parse_failed");
  }
}

/**
 * `material_import` (D29, D33, D34): read the upload from MATERIAL_UPLOAD_DIR, check its hash and
 * page limit, then run the reference importer for the form's `kind` (authoritative): lecture ->
 * importCustomLecture (PDF only), umbrella -> importUmbrella (PDF, text or Markdown). The upload id
 * is recorded on the new version's metadata so Django can link the upload to it, and a lecture's
 * session type (lecture, tutorial or lab; Django resolves it, revisions keep their original's) with it.
 */
const UPLOAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Whether a material version's stored upload still exists on the shared volume. */
async function hasStoredOriginal(tenantId: string, versionId: string, dir: string) {
  const row = (
    await db.tenant(tenantId).query<{ upload_id: string | null }>(
      "SELECT metadata->>'upload_id' AS upload_id FROM material_versions WHERE tenant_id=$1 AND id=$2",
      [tenantId, versionId],
    )
  ).rows[0];
  if (!row?.upload_id || !UPLOAD_ID.test(row.upload_id)) return false;
  return access(join(dir, row.upload_id)).then(() => true, () => false);
}

const materialImport: Handler = async (job, { tenantId }) => {
  const p = job.payload;
  const ctx = await actor(job, tenantId, p.locale);
  const dir = process.env.MATERIAL_UPLOAD_DIR;
  if (!dir) throw new Error("MATERIAL_UPLOAD_DIR is not set");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(join(dir, p.upload_id))); // upload_id is a schema-checked uuid
  } catch {
    throw new AppError(400, "UPLOAD_MISSING");
  }
  if (createHash("sha256").update(bytes).digest("hex") !== p.sha256) throw new AppError(400, "UPLOAD_HASH_MISMATCH");
  const isPdf = p.content_type === "application/pdf";
  if (p.kind === "lecture" && !isPdf) throw new SourceError("unsupported_file");
  if (isPdf) {
    const limit = Math.min(Number(process.env.MAX_MATERIAL_PAGES) || MAX_PAGES_CEILING, MAX_PAGES_CEILING);
    if ((await pdfPages(bytes)) > limit) throw new SourceError("too_many_pages");
  }
  const common = {
    title: p.title,
    filename: p.file_name,
    bytes,
    ...(p.source_key ? { sourceKey: p.source_key } : {}),
    ...(p.revision_of ? { revisionOf: p.revision_of } : {}),
  };
  const imported =
    p.kind === "lecture"
      ? await importCustomLecture(ctx, common)
      : await importUmbrella(ctx, { ...common, rightsConfirmed: p.rights_confirmed, rightsReference: p.rights_reference ?? "" });
  const scoped = db.tenant(tenantId);
  if (process.env.NOTCH_REQUIRE_MATERIAL_REVIEW !== "1")
    await autoPublishVersion(tenantId, imported.id, job.requested_by);
  // A duplicate keeps the earlier upload as its original file, unless that file is gone (for example storage
  // that did not survive a redeploy): then this upload, with the same content, becomes the original.
  if ((imported.duplicate || imported.deduplicated) && (await hasStoredOriginal(tenantId, imported.id, dir)))
    return {
      tokens: 0,
      result: { material_version_id: null, duplicate_of: imported.id, pages: imported.pages ?? 0, chunks: 0, ocr_pages_needed: [] },
    };
  await scoped.query(
    "UPDATE material_versions SET metadata = metadata || jsonb_build_object('upload_id', $3::text) || " +
      "CASE WHEN $4::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('session_type', $4::text) END WHERE tenant_id=$1 AND id=$2",
    [tenantId, imported.id, p.upload_id, p.kind === "lecture" ? (p.session_type ?? null) : null],
  );
  const chunks = (
    await scoped.query<{ page: number | null; size: number }>(
      "SELECT page, length(text_content) AS size FROM evidence_chunks WHERE tenant_id=$1 AND version_id=$2 ORDER BY page",
      [tenantId, imported.id],
    )
  ).rows;
  return {
    tokens: 0,
    result: {
      material_version_id: imported.id,
      duplicate_of: null,
      pages: imported.pages ?? chunks.length,
      chunks: chunks.length,
      ocr_pages_needed: chunks.filter((c) => c.page !== null && c.size < SPARSE_PAGE_CHARS).map((c) => c.page!),
    },
  };
};

export const HANDLERS: Record<Kind, Handler> = {
  prerequisite_extract: prerequisiteExtract,
  build_request: buildRequest,
  tutor_answer: tutorAnswer,
  question_draft: questionDraft,
  slide_ocr: slideOcr,
  material_import: materialImport,
};
