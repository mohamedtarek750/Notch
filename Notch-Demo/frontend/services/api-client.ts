import { isLiveMode } from "./api-mode";
import { redirectExpiredSession } from "./session-redirect";
import { studentHomePreviewResponse } from "./student-home-preview";
import type { BankDashboard, BankItem, BankOptions, BankRun, BankSection, DraftMix, SavedExamStyle } from "./api-types";
import type { LearningActivity, LearningHistory, LearningOverview, LearningQuery, Planner, PlannerQuery, Roadmap } from "./api-types";
import type { LabId, LabSettings, LearnableKey, OnboardingDraft, OnboardingState, Personalization, PreferenceSignalName, TeachingActionName, TeachingDetourDecision } from "./api-types";
import type { DiagnosisAction, DiagnosisEpisode, DiagnosisList, DiagnosisStart } from "./api-types";
import type { LearningPositions, ResumeDestination, SavePosition, SessionSummary, TeachingSession, TutorDetail, TutorStyle } from "./api-types";
import type { ExplanationShownRequest, ExplanationShownResult, StudioEvent, StudioEventResult, LearningReadiness, LearningStructure, NextActivity, PrerequisiteWarningRequest, PrerequisiteWarningResult, AdvisorStudentView, ExamPlan, Readiness, SurveyAnswers, GraphProposal, Dashboard, ConceptDetailData, Announcement, BankDraft, BankReview, BuildAction, BuildCreate, BuildHistory, ConfidenceOverview, ConfidenceState, EdgeReview, GraphRelease, Job, TutorAnswer, TutorRequest, AttemptRequest, AttemptResult, Caseload, Course, CourseSettings, Faculty, HintRequest, HintResult, Item, LectureMaterial, Material, Me, Page, PageReview, Path, PracticeRequest, StudyMap } from "./api-types";

/** `?from=&to=&course_id=&view=&limit=` for GET /me/planner; omitted values use the server defaults. */
export const plannerQuery = (query: PlannerQuery) => {
  const params = new URLSearchParams();
  for (const key of ["from", "to", "course_id", "view"] as const) if (query[key]) params.set(key, query[key]!);
  if (query.limit) params.set("limit", String(query.limit));
  const text = params.toString();
  return text ? `?${text}` : "";
};

/** `?course_id=&weeks=` for the dashboard endpoints; omitted values use the server defaults. */
export const learningQuery = (query: LearningQuery) => {
  const params = new URLSearchParams();
  if (query.course_id) params.set("course_id", query.course_id);
  if (query.weeks) params.set("weeks", String(query.weeks));
  const text = params.toString();
  return text ? `?${text}` : "";
};

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type ClientOptions = { fetch?: typeof fetch; readCookie?: () => string };
/** Phase 8: only the contracted keys of each event type are sent, whatever else the caller passes. */
function studioEventBody(event: StudioEvent, client_sequence: number) {
  switch (event.event_type) {
    case "teaching_checkpoint": return { event_type: event.event_type, teaching_session_id: event.teaching_session_id, delivery_id: event.delivery_id, client_sequence };
    case "lab_interaction": return { event_type: event.event_type, teaching_session_id: event.teaching_session_id, lab_id: event.lab_id, action: event.action, client_sequence };
    case "preference_changed": return { event_type: event.event_type, preference: event.preference, value: event.value, client_sequence };
  }
}

export function createApiClient(options: ClientOptions = {}) {
  const send = options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const cookie = options.readCookie ?? (() => typeof document === "undefined" ? "" : document.cookie);
  const csrfToken = () => {
    const value = cookie().split(";").map(c => c.trim()).find(c => c.startsWith("csrftoken="))?.slice("csrftoken=".length);
    if (!value) return "";
    try { return decodeURIComponent(value); } catch { return ""; }
  };

  async function request<T>(path: string, method = "GET", body?: unknown, extraHeaders?: Record<string, string>): Promise<T> {
    return (await exchange<T>(path, method, body, extraHeaders)).data;
  }

  async function exchange<T>(path: string, method = "GET", body?: unknown, extraHeaders?: Record<string, string>): Promise<{ status: number; data: T }> {
    if (!isLiveMode()) throw new Error("API requests are disabled in demo mode.");
    const headers = new Headers({ Accept: "application/json" });
    const preview = studentHomePreviewResponse(path, method, body);
    if (!preview && method !== "GET") {
      if (!csrfToken()) await request<void>("/auth/csrf");
      const token = csrfToken();
      if (!token) throw new ApiError(403, "csrf", "CSRF cookie is unavailable. Check the same-site API connection and retry.");
      headers.set("X-CSRFToken", token);
    }
    for (const [name, value] of Object.entries(extraHeaders ?? {})) headers.set(name, value);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    // Never cache account/learning responses or automatically retry writes.
    const response = preview ?? await send(`/api/v1${path}`, { method, headers, credentials: "same-origin", cache: "no-store", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    if (response.status === 204) return { status: 204, data: undefined as T };
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      redirectExpiredSession(response.status, path);
      const error = payload?.error;
      throw new ApiError(response.status, typeof error?.code === "string" ? error.code : "request_failed", typeof error?.message === "string" ? error.message : `Request failed (${response.status}).`, error?.details);
    }
    return { status: response.status, data: payload as T };
  }
  const idempotencyKey = () => ({ "Idempotency-Key": globalThis.crypto.randomUUID() });

  const coursePath = (id: string) => `/courses/${encodeURIComponent(id)}`;
  const withCursor = (path: string, cursor?: string) => cursor ? `${path}?${new URLSearchParams({ cursor })}` : path;
  return {
    /** Generic JSON call for feature modules with their own typed wrappers (the Admin Portal). */
    request,
    login: (email: string, password: string) => request<Me>("/auth/login", "POST", { email, password }),
    logout: () => request<void>("/auth/logout", "POST"),
    me: () => request<Me>("/me"),
    roadmap: () => request<Roadmap>("/me/roadmap"),
    learningHistory: (query: LearningQuery = {}) => request<LearningHistory>(`/me/learning/history${learningQuery(query)}`),
    learningActivity: (query: LearningQuery = {}) => request<LearningActivity>(`/me/learning/activity${learningQuery(query)}`),
    learningOverview: (query: LearningQuery = {}) => request<LearningOverview>(`/me/learning/overview${learningQuery(query)}`),
    planner: (query: PlannerQuery = {}) => request<Planner>(`/me/planner${plannerQuery(query)}`),
    savePreferences: (preferences: NonNullable<Me["preferences"]>) =>
      request<NonNullable<Me["preferences"]>>("/me/preferences", "PUT", preferences),
    onboarding: () => request<OnboardingState>("/me/onboarding"),
    saveOnboardingDraft: (draft: OnboardingDraft) => request<OnboardingState>("/me/onboarding", "PUT", { draft }),
    /** Phase 7: learned lesson defaults. Choices are counted only while automatic personalization is on. */
    personalization: () => request<Personalization>("/me/personalization"),
    savePersonalization: (input: { automatic?: boolean; locks?: LearnableKey[] }) => request<Personalization>("/me/personalization", "PUT", input),
    recordChoice: (signal: PreferenceSignalName, value: string) => request<{ recorded: boolean }>("/me/personalization/choices", "POST", { signal, value }),
    resetPersonalization: () => request<Personalization>("/me/personalization/reset", "POST", {}),
    completeOnboarding: () => request<OnboardingState>("/me/onboarding/complete", "POST", {}),
    courses: (cursor?: string) => request<Page<Course>>(withCursor("/courses", cursor)),
    faculties: () => request<Faculty[]>("/catalog/faculties"),
    studyMap: (majorId: string) => request<StudyMap>(`/catalog/majors/${encodeURIComponent(majorId)}/study-map`),
    enroll: (courseId: string) => request<Me>(`${coursePath(courseId)}/enroll`, "POST"),
    consent: (courseId: string, action: "accept" | "withdraw", formVersion: string) =>
      request<Me>("/consent", "POST", { course_id: courseId, action, form_version: formVersion }),
    next: (courseId: string, input: PracticeRequest = {}) => request<Item>(`${coursePath(courseId)}/practice/next`, "POST", { objective_id: input.objective_id, kind: input.kind }),
    attempt: (courseId: string, input: AttemptRequest) => request<AttemptResult>(`${coursePath(courseId)}/attempts`, "POST", {
      delivery_id: input.delivery_id, client_sequence: input.client_sequence,
      selected_option_id: input.selected_option_id, unknown: input.unknown, context: input.context,
    }),
    announcements: (courseId: string, cursor?: string) => request<Page<Announcement>>(withCursor(`${coursePath(courseId)}/announcements`, cursor)),
    path: (courseId: string) => request<Path>(`${coursePath(courseId)}/path`),
    settings: (courseId: string) => request<CourseSettings>(`${coursePath(courseId)}/settings`),
    saveSettings: (courseId: string, input: CourseSettings) => request<CourseSettings>(`${coursePath(courseId)}/settings`, "PUT", { tutor_strictness: input.tutor_strictness }),
    materials: (courseId: string, cursor?: string) => request<Page<Material>>(withCursor(`${coursePath(courseId)}/materials`, cursor)),
    lectureMaterial: (courseId: string, materialId: string) => request<LectureMaterial>(`${coursePath(courseId)}/materials/${encodeURIComponent(materialId)}`),
    reviewPage: (courseId: string, materialId: string, pageId: string, input: PageReview) => request<void>(`${coursePath(courseId)}/materials/${encodeURIComponent(materialId)}/pages/${encodeURIComponent(pageId)}/review`, "POST", { status: input.status, ...(input.note ? { note: input.note } : {}) }),
    /** 200 carries the answer; 202 carries a job to poll with job(). The question is never stored by the client. */
    tutor: async (courseId: string, input: TutorRequest): Promise<{ answer: TutorAnswer } | { job: Job }> => {
      const { status, data } = await exchange<TutorAnswer | Job>(`${coursePath(courseId)}/tutor`, "POST", { question: input.question, ...(input.locale ? { locale: input.locale } : {}), ...(input.style ? { style: input.style } : {}), ...(input.purpose ? { purpose: input.purpose } : {}), ...(input.objective_id ? { objective_id: input.objective_id } : {}), ...(input.structured ? { structured: true, detail: input.detail ?? "standard" } : {}) }, idempotencyKey());
      return status === 202 ? { job: data as Job } : { answer: data as TutorAnswer };
    },
    job: (jobId: string) => request<Job>(`/jobs/${encodeURIComponent(jobId)}`),
    bank: (courseId: string) => request<BankDashboard>(`${coursePath(courseId)}/question-bank`),
    bankItems: (courseId: string, cursor?: string) => request<Page<BankItem>>(withCursor(`${coursePath(courseId)}/question-bank/items`, cursor)),
    labSettings: (courseId: string) => request<LabSettings>(`${coursePath(courseId)}/labs`),
    saveLabSettings: (courseId: string, approvals: { concept_id: string; lab_id: LabId }[]) =>
      request<LabSettings>(`${coursePath(courseId)}/labs`, "PUT", { approvals }),
    saveExamStyle: (courseId: string, input: SavedExamStyle) => request<SavedExamStyle>(`${coursePath(courseId)}/question-bank/exam-style`, "PUT", input),
    bankDrafts: (courseId: string, options: { status?: "draft" | "approved" | "rejected"; cursor?: string } = {}) => {
      const query = new URLSearchParams({ ...(options.status ? { status: options.status } : {}), ...(options.cursor ? { cursor: options.cursor } : {}) }).toString();
      return request<Page<BankDraft>>(`${coursePath(courseId)}/question-bank/drafts${query ? `?${query}` : ""}`);
    },
    bankOptions: (courseId: string) => request<BankOptions>(`${coursePath(courseId)}/question-bank/options`),
    bankRun: (courseId: string) => request<BankRun | null>(`${coursePath(courseId)}/question-bank/run`),
    startBankRun: (courseId: string, input: DraftMix & { id: string; bank: BankSection; objective_ids: string[]; confirmed_calls: number }) =>
      request<BankRun>(`${coursePath(courseId)}/question-bank/run`, "POST", input),
    actOnBankRun: (courseId: string, input: { id: string; request_id: string; action: "retry" | "resume"; confirmed_calls: number }) =>
      request<BankRun>(`${coursePath(courseId)}/question-bank/run`, "PATCH", input),
    reviewBankDrafts: (courseId: string, input: BankReview) => request<void>(`${coursePath(courseId)}/question-bank/review`, "POST", { ids: input.ids, decision: input.decision }),
    publishMaterial: (materialId: string) => request<Material>(`/materials/${encodeURIComponent(materialId)}/publish`, "POST"),
    graph: (courseId: string) => request<GraphRelease>(`${coursePath(courseId)}/graph`),
    builds: (courseId: string) => request<BuildHistory>(`${coursePath(courseId)}/knowledge/builds`),
    confidence: (courseId: string) => request<ConfidenceOverview>(`${coursePath(courseId)}/knowledge/confidence`),
    saveConfidenceThreshold: (courseId: string, threshold: number) =>
      request<Pick<ConfidenceOverview, "threshold" | "publish_error">>(`${coursePath(courseId)}/knowledge/confidence`, "PATCH", { threshold }),
    decideConfidence: (courseId: string, proposalId: string, conceptId: string, decision: "approve" | "reject", justification?: string) =>
      request<ConfidenceState>(`${coursePath(courseId)}/knowledge/confidence/${encodeURIComponent(proposalId)}`, "POST",
        { concept_id: conceptId, decision, ...(justification ? { justification } : {}) }),
    createBuild: (courseId: string, input: BuildCreate) => request<Job>(`${coursePath(courseId)}/knowledge/builds`, "POST", input, idempotencyKey()),
    buildAction: (courseId: string, jobId: string, input: BuildAction) => request<Job>(`${coursePath(courseId)}/knowledge/builds/${encodeURIComponent(jobId)}`, "POST", { action: input.action }),
    proposal: (courseId: string) => request<GraphProposal>(`${coursePath(courseId)}/knowledge/proposal`),
    reviewEdges: (courseId: string, input: EdgeReview) => request<void>(`${coursePath(courseId)}/knowledge/edges/review`, "POST", input),
    publishGraph: (courseId: string) => request<GraphRelease>(`${coursePath(courseId)}/knowledge/publish`, "POST"),
    examPlan: (courseId: string) => request<ExamPlan>(`${coursePath(courseId)}/exam-plan`),
    saveExamPlan: (courseId: string, input: ExamPlan) => request<ExamPlan>(`${coursePath(courseId)}/exam-plan`, "PUT", input),
    readiness: (courseId: string) => request<Readiness>(`${coursePath(courseId)}/readiness`),
    startMock: (courseId: string, examId: string) => request<Item[]>(`${coursePath(courseId)}/mock-exams/${encodeURIComponent(examId)}/start`, "POST"),
    finishMock: (courseId: string, examId: string) => request<Readiness>(`${coursePath(courseId)}/mock-exams/${encodeURIComponent(examId)}/finish`, "POST", {}),
    startPosttest: (courseId: string) => request<Item[]>(`${coursePath(courseId)}/posttest/start`, "POST"),
    finishPosttest: (courseId: string) => request<Readiness>(`${coursePath(courseId)}/posttest/finish`, "POST"),
    survey: (courseId: string, answers: SurveyAnswers) => request<void>(`${coursePath(courseId)}/survey`, "POST", { answers }),
    dashboard: (courseId: string) => request<Dashboard>(`${coursePath(courseId)}/dashboard`),
    conceptDetail: (courseId: string, objectiveId: string) => request<ConceptDetailData>(`${coursePath(courseId)}/concepts/${encodeURIComponent(objectiveId)}`),
    advisorStudent: (studentId: string) => request<AdvisorStudentView>(`/advisor/students/${encodeURIComponent(studentId)}`),
    caseload: (cursor?: string) => request<Caseload>(withCursor("/advisor/caseload", cursor)),
    /** T-12 learning page reads; the backend decides bands, warnings and the next activity. */
    structure: (courseId: string) => request<LearningStructure>(`${coursePath(courseId)}/learning/structure`),
    teachingSession: (courseId: string, objectiveId: string) => request<{ session: TeachingSession | null }>(`${coursePath(courseId)}/learning/teaching?${new URLSearchParams({ objective_id: objectiveId })}`),
    startTeaching: (courseId: string, input: { objective_id: string; locale?: "ar" | "en"; style?: TutorStyle; detail?: TutorDetail }) =>
      request<{ session: TeachingSession }>(`${coursePath(courseId)}/learning/teaching`, "POST", input),
    teachingAction: (courseId: string, sessionId: string, input: { action: TeachingActionName; text?: string; index?: number; component_id?: string; value?: number; decision?: TeachingDetourDecision }) =>
      request<{ session: TeachingSession }>(`${coursePath(courseId)}/learning/teaching/${encodeURIComponent(sessionId)}/actions`, "POST", input),
    learningReadiness: (courseId: string, objectiveId: string) => request<LearningReadiness>(`${coursePath(courseId)}/learning/readiness?${new URLSearchParams({ objective_id: objectiveId })}`),
    nextActivity: (courseId: string, objectiveId?: string) => request<NextActivity>(`${coursePath(courseId)}/learning/next${objectiveId ? `?${new URLSearchParams({ objective_id: objectiveId })}` : ""}`),
    prerequisiteWarning: (courseId: string, input: PrerequisiteWarningRequest) => request<PrerequisiteWarningResult>(`${coursePath(courseId)}/learning/prerequisite-warnings`, "POST", {
      target_objective_id: input.target_objective_id, prerequisite_objective_id: input.prerequisite_objective_id, decision: input.decision, client_sequence: input.client_sequence,
    }),
    studioEvent: (courseId: string, event: StudioEvent, clientSequence: number) => request<StudioEventResult>(`${coursePath(courseId)}/learning/studio-events`, "POST", studioEventBody(event, clientSequence)),
    explanationShown: (courseId: string, input: ExplanationShownRequest) => request<ExplanationShownResult>(`${coursePath(courseId)}/learning/explanations`, "POST", {
      job_id: input.job_id, objective_id: input.objective_id, style: input.style, regenerated: input.regenerated ?? false, client_sequence: input.client_sequence,
    }),
    /** Phase 5 diagnosis episodes. Items come from the approved bank and are graded by `attempt`. */
    diagnosis: (courseId: string, targetObjectiveId: string) => request<DiagnosisList>(`${coursePath(courseId)}/learning/diagnosis?${new URLSearchParams({ target_objective_id: targetObjectiveId })}`),
    startDiagnosis: (courseId: string, input: DiagnosisStart) => request<DiagnosisEpisode>(`${coursePath(courseId)}/learning/diagnosis`, "POST", {
      target_objective_id: input.target_objective_id, prerequisite_objective_id: input.prerequisite_objective_id, trigger: input.trigger ?? "proactive", ...(input.parent_id ? { parent_id: input.parent_id } : {}),
    }),
    diagnosisAction: (courseId: string, episodeId: string, action: DiagnosisAction) => request<DiagnosisEpisode>(`${coursePath(courseId)}/learning/diagnosis/${encodeURIComponent(episodeId)}/${action}`, "POST"),
    learningPosition: (courseId: string) => request<LearningPositions>(`${coursePath(courseId)}/learning/position`),
    saveLearningPosition: (courseId: string, input: SavePosition) => request<ResumeDestination>(`${coursePath(courseId)}/learning/position`, "PUT", input),
    sessionSummary: (courseId: string, key: string) => request<SessionSummary>(`${coursePath(courseId)}/learning/sessions/${encodeURIComponent(key)}/summary`),
    diagnosisPractice: (courseId: string, episodeId: string) => request<Item>(`${coursePath(courseId)}/learning/diagnosis/${encodeURIComponent(episodeId)}/practice`, "POST"),
    hint: (courseId: string, input: HintRequest) => request<HintResult>(`${coursePath(courseId)}/hints`, "POST", { delivery_id: input.delivery_id, client_sequence: input.client_sequence }),
  };
}

export const api = createApiClient();
export type ApiClient = ReturnType<typeof createApiClient>;
