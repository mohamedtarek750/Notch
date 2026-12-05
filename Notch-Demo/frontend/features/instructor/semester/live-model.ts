import { ApiError } from "@/services/api-client";
import type { GraphProposal, Material } from "@/services/api-types";

/**
 * Pure model for Semester Preparation in live mode (D46). Lectures are `role=instructor`
 * materials, references are `role=umbrella`; everything shown comes from
 * GET /courses/{id}/materials and GET /courses/{id}/knowledge/proposal.
 */

export type Copy = { en: string; ar: string };
export const SOURCE_ROLES = {
  en: "Lectures provide the concepts. Reference files are used to find links between them.",
  ar: "توفّر المحاضرات المفاهيم، وتُستخدم الملفات المرجعية للعثور على الروابط بينها.",
};
export type MaterialKind = "lecture" | "umbrella";

/** File state from Material.status (D46 point 4). */
export type FileState = "processing" | "failed" | "ready" | "published";
/** Per-lecture "process" state: pages reviewed and published (D46 point 4). */
export type LectureProcess = "processing" | "failed" | "needs-review" | "reviewed" | "published";

export const isReference = (m: Material) => m.role === "umbrella";
export const materialKey = (m: Material) => m.upload_id ?? m.id;
export const materialAnchor = (m: Material) => `material-${m.id}`;

export function fileState(m: Material): FileState {
  if (m.status === "processing") return "processing";
  if (m.status === "failed") return "failed";
  if (m.status === "published") return "published";
  return "ready";
}

export function pendingPages(m: Material) {
  return (m.pages ?? []).filter(p => p.status === "pending").length;
}

export function lectureProcess(m: Material): LectureProcess {
  const file = fileState(m);
  if (file === "processing" || file === "failed" || file === "published") return file;
  return pendingPages(m) > 0 || !(m.pages ?? []).length ? "needs-review" : "reviewed";
}

/** Current versions only; lectures by number (unnumbered last), then title. */
export function splitMaterials(materials: Material[]) {
  const inFlight = (m: Material) => fileState(m) === "processing" || fileState(m) === "failed";
  // A duplicate upload resolves to the original material (same id): show it once.
  const seen = new Set<string>();
  const originals = new Set(materials.filter(m => !m.duplicate_of).map(m => m.id));
  const current = materials.filter(m => {
    if (inFlight(m)) return true;
    if (m.duplicate_of && originals.has(m.duplicate_of)) return false;
    if (m.current_version === false || seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  const byNumber = (a: Material, b: Material) =>
    (a.lecture_number ?? Number.MAX_SAFE_INTEGER) - (b.lecture_number ?? Number.MAX_SAFE_INTEGER) || a.title.localeCompare(b.title);
  return {
    lectures: current.filter(m => !isReference(m)).sort(byNumber),
    references: current.filter(isReference).sort((a, b) => a.title.localeCompare(b.title)),
  };
}

/**
 * Builds need approved lecture pages. Published references can also have approved
 * unnumbered sections, which the materials API does not include in its page list.
 */
export function buildDocumentIds(materials: Material[]) {
  const ready = materials.filter(m => m.current_version !== false && (fileState(m) === "ready" || fileState(m) === "published")
    && ((m.pages ?? []).some(p => p.status === "approved") || (isReference(m) && fileState(m) === "published")));
  return [...new Set(ready.map(m => m.id))];
}

export function proposalCounts(proposal: GraphProposal | null) {
  return { concepts: proposal?.concepts.length ?? 0, links: proposal?.edges.length ?? 0 };
}

/** Identity of a proposal and its saved review, so review state resets only when the server changes. */
export function proposalKey(proposal: GraphProposal | null) {
  if (!proposal) return "none";
  return [proposal.proposal_id, ...proposal.concepts.map(c => c.id), ...proposal.edges.map(e => `${e.id}:${e.status}:${e.kind}`)].join("|");
}

const LECTURE_TYPES = /\.pdf$/i;
const REFERENCE_TYPES = /\.(pdf|txt|md|markdown)$/i;
export const ACCEPT = { lecture: ".pdf,application/pdf", umbrella: ".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown" } as const;

export function titleFromFileName(name: string) {
  return (name.replace(/\.[^.]+$/, "").trim() || name).slice(0, 200);
}

/** Client-side hint only; the server's unsupported_type answer is authoritative. */
export function acceptsFile(kind: MaterialKind, name: string) {
  return (kind === "lecture" ? LECTURE_TYPES : REFERENCE_TYPES).test(name);
}

const ENGINE_FAILURES: Record<string, Copy> = {
  unsupported_type: { en: "This file type is not supported. Lectures must be PDF; references may be PDF, text or Markdown.", ar: "نوع الملف غير مدعوم. يجب أن تكون المحاضرات بصيغة PDF، والمراجع بصيغة PDF أو نص أو Markdown." },
  parse_failed: { en: "The file could not be read.", ar: "تعذّرت قراءة الملف." },
  too_many_pages: { en: "The file has more pages than the server allows.", ar: "يحتوي الملف على صفحات أكثر مما يسمح به الخادم." },
  upload_missing: { en: "The engine could not find the uploaded file.", ar: "لم يعثر المحرك على الملف المرفوع." },
  upload_hash_mismatch: { en: "The file did not pass its integrity check.", ar: "لم يجتز الملف فحص سلامته." },
  invalid_engine_result: { en: "The engine returned an invalid processing result.", ar: "أعاد المحرك نتيجة معالجة غير صالحة." },
  stale_source: { en: "This file was replaced while the upload was processing. Select the current file and try again.", ar: "استُبدل هذا الملف أثناء معالجة الرفع. اختر الملف الحالي وحاول مرة أخرى." },
  revision_required: { en: "A file with this title already exists. Use Replace to add a new version.", ar: "يوجد ملف بهذا العنوان بالفعل. استخدم «استبدال» لإضافة نسخة جديدة." },
};

/** Why an imported material failed (Material.error_code). */
export function failureText(code: string | null | undefined): Copy {
  return (code && ENGINE_FAILURES[code]) || { en: `Processing failed (${code ?? "unknown"}).`, ar: `تعذّرت المعالجة (${code ?? "unknown"}).` };
}

/** Plain-language, bilingual message for an upload, numbering or build failure. */
export function errorText(error: unknown): Copy {
  if (error instanceof ApiError) {
    const server = error.message;
    if (error.status === 401) return { en: "Your session has expired. Sign in again.", ar: "انتهت جلستك. سجّل الدخول مرة أخرى." };
    if (error.status === 403) return { en: "Your course role does not allow this action.", ar: "لا يسمح دورك في المقرر بهذا الإجراء." };
    if (error.status === 404) return { en: "This course or file is not available to you.", ar: "هذا المقرر أو الملف غير متاح لك." };
    if (error.status === 413 || error.code === "file_too_large") return { en: `The file is larger than the server limit. ${server}`, ar: "الملف أكبر من الحد الذي يسمح به الخادم." };
    if (error.code === "lecture_number_taken") return { en: "Another lecture of this course already has this number.", ar: "محاضرة أخرى في هذا المقرر تستخدم هذا الرقم." };
    if (error.code === "not_a_lecture") return { en: "Only lectures have a lecture number.", ar: "رقم المحاضرة للمحاضرات فقط." };
    if (error.status === 409) return { en: `This cannot be done yet: ${server}`, ar: "لا يمكن تنفيذ ذلك الآن. انتظر انتهاء المعالجة ثم أعد المحاولة." };
    if (error.status === 400 && error.details && "file" in error.details) return ENGINE_FAILURES.unsupported_type;
    if (error.status === 400) return { en: `The server rejected the request. ${server}`, ar: "رفض الخادم الطلب. تحقق من الحقول وأعد المحاولة." };
    if (error.status >= 500) return { en: "The server is unavailable. Try again shortly.", ar: "الخادم غير متاح. حاول مرة أخرى بعد قليل." };
    return { en: server, ar: "تعذّر إكمال الطلب." };
  }
  return { en: "The request could not be completed. Check your connection and retry.", ar: "تعذّر إكمال الطلب. تحقق من الاتصال وأعد المحاولة." };
}

type SemesterApi = {
  materials: (courseId: string, cursor?: string) => Promise<{ items: Material[]; next_cursor?: string | null }>;
  proposal: (courseId: string) => Promise<GraphProposal>;
};

/** Loads every page of materials plus the latest proposal; a missing proposal is not an error. */
export async function loadSemester(client: SemesterApi, courseId: string, includeProposal = true) {
  const materials: Material[] = [];
  let cursor: string | undefined;
  do {
    const page = await client.materials(courseId, cursor);
    materials.push(...page.items);
    cursor = page.next_cursor ?? undefined;
  } while (cursor);
  let proposal: GraphProposal | null = null;
  if (!includeProposal) return { materials, proposal, proposalError: null };
  try {
    const value = await client.proposal(courseId);
    proposal = value.proposal_id ? { ...value, concepts: value.concepts ?? [], edges: value.edges ?? [] } : null;
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) return { materials, proposal, proposalError: e };
  }
  return { materials, proposal, proposalError: null };
}
