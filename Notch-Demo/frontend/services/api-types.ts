/** Student API shapes from docs/backend/openapi.yaml. */
import type {
  ComposableTeachingCanvas as ConnectedTeachingCanvas,
  TeachingPrimitive as ConnectedTeachingPrimitive,
} from "./teaching-canvas-core";

export type Bilingual = { ar: string; en: string };
export type Role = "student" | "instructor" | "advisor";
export type Me = {
  id: string;
  /** "admin" only for staff administrators without an academic membership. */
  role: Role | "admin";
  /** Present for Admin Portal administrators: backend-granted capabilities such as "admin.users.create". */
  admin?: { capabilities: string[]; is_superuser: boolean };
  name: Bilingual;
  courses: { course_id: string; access_role: Role; consent: "none" | "active" | "withdrawn"; can_review?: boolean; can_publish?: boolean }[];
  preferences?: { lesson_language?: "ar" | "en" | "mixed"; presentation?: "short" | "detailed" | "steps" | "example"; ui_language?: "ar" | "en" };
  /** The consent form version POST /consent accepts. */
  consent_version?: string;
  onboarding_completed?: boolean;
};
export type OnboardingAnswers = {
  interface_language: "english" | "arabic";
  /** Egyptian Arabic applies to explanations and the tutor only; scored questions keep their approved language. */
  learning_language: "english" | "arabic_technical" | "egyptian_arabic" | "mixed";
  practice_language: "english" | "arabic_technical" | "choose_during_practice";
  presentations: ("step_by_step" | "worked_examples" | "visual_explanations" | "interactive_activities" | "short_summaries" | "automatic")[];
  explanation_detail: "short" | "balanced" | "detailed" | "depends";
  learning_goals: ("deep_understanding" | "academic_performance" | "exam_preparation" | "foundations" | "practical_application")[];
  session_duration: "under_15" | "15_30" | "30_60" | "over_60" | "varies";
  study_organization: "regularly" | "after_lectures" | "before_exams" | "free_time" | "no_fixed_routine";
  activities: ("practice_questions" | "interactive_labs" | "tutor_conversation" | "visual_canvas" | "review_summaries" | "automatic")[];
  guidance: "recommended" | "balanced" | "independent";
};
/** Every answer is optional; a missing answer means NOTCH decides. `skipped` lists questions passed over. */
export type OnboardingDraft = Partial<OnboardingAnswers> & { skipped?: (keyof OnboardingAnswers)[] };
export type OnboardingState = { draft: OnboardingDraft; completed: boolean };
/** Phase 7 (D-LS1): counts of explicit lesson choices, the learned defaults, and the learner's controls. */
export type PreferenceSignalName = "style" | "detail" | "language" | "activity";
export type LearnableKey = "style" | "detail" | "language";
export type Personalization = {
  automatic: boolean;
  locks: LearnableKey[];
  signals: { signal: PreferenceSignalName; value: string; count: number; last_day: string }[];
  learned: Partial<{ style: Exclude<TutorStyle, "default">; detail: TutorDetail; language: "ar" | "en" }>;
  learn_after: number;
  policy_version: string;
};
export type Semester = "fall" | "spring" | "summer";
/** An academic term as every API returns it. Labels are built from semester and year (lib/academic-term). */
export type AcademicTerm = { id: string; code: string; semester: Semester; year: number; name: Bilingual; is_current: boolean };
export type Course = {
  id: string;
  code?: string;
  title: Bilingual;
  major_id?: string | null;
  prerequisites?: string[];
  open_enrollment?: boolean;
  tutor_strictness?: "hints-only" | "hints-then-answer" | "answer-allowed";
  /** The term this course belongs to, set by an administrator. Not the platform's current term. */
  term?: AcademicTerm | null;
};
export type Page<T> = { items: T[]; next_cursor: string | null };
export type Major = { id: string; faculty_id?: string; name: Bilingual };
export type Faculty = { id: string; name: Bilingual; majors?: Major[] };
export type StudyMap = { major?: Major; terms?: { label: string; courses: Course[] }[] };
export type ItemKind = "choice" | "transfer" | "critique";
export type Item = {
  delivery_id: string;
  item_id?: string;
  objective_id: string;
  kind: ItemKind;
  difficulty?: "easy" | "medium" | "hard";
  prompt: Bilingual;
  options?: { id: string; text: Bilingual }[];
  steps?: { id: string; text: Bilingual }[];
  hints_available?: number;
  answered?: boolean;
  reason?: "continue" | "review_prerequisite" | "spaced_review" | "exam_focus" | "diagnostic";
};
export type PracticeRequest = { objective_id?: string; kind?: ItemKind };
export type AttemptRequest = {
  delivery_id: string;
  client_sequence: number;
  selected_option_id?: string;
  unknown?: boolean;
  context?: "practice" | "diagnostic" | "mock" | "review" | "lecture_check" | "posttest";
};
export type AttemptResult = {
  event_id: string;
  is_correct?: boolean;
  duplicate: boolean;
  feedback?: Bilingual;
  correct_option_id?: string;
  mastery?: number;
  band?: "needs_support" | "developing" | "proficient" | "mastered";
  recommendation?: { next_objective_id?: string; reason_code?: "continue" | "review_prerequisite" | "spaced_review" | "exam_focus"; path?: string[] };
};
export type HintRequest = { delivery_id: string; client_sequence: number };
export type HintResult = { event_id?: string; hint?: Bilingual; hint_level?: number; duplicate?: boolean };
export type Band = NonNullable<AttemptResult["band"]>;
export type Recommendation = NonNullable<AttemptResult["recommendation"]>;
export type Path = {
  diagnostic_done?: boolean;
  next?: Recommendation;
  objectives?: { objective: { id: string; course_id?: string; title?: Bilingual }; mastery?: number; assessed?: boolean; practice_available?: boolean; band?: Band }[];
  unavailable_concepts?: { id: string; title: Bilingual }[];
  has_practice_questions?: boolean;
};
export type TutorStrictness = NonNullable<Course["tutor_strictness"]>;
export type CourseSettings = { tutor_strictness: TutorStrictness };
export type PageStatus = "pending" | "approved" | "quarantined" | "rejected";
export type MaterialSource =
  | { available: true; content_type: "application/pdf"; reason: null }
  | { available: false; content_type: null; reason: "not_stored" | "removed" | "not_pdf" };
export type MaterialPage = { id: string; page: number; status: PageStatus };
export type Material = {
  id: string;
  source_key?: string;
  title: string;
  role?: "instructor" | "umbrella";
  /** Lecture files only (from material metadata; lecture when not set); null for references. */
  session_type?: SessionType | null;
  status?: string;
  page_count?: number;
  current_version?: boolean;
  upload_id?: string | null;
  file_name?: string | null;
  duplicate_of?: string;
  error_code?: string | null;
  /** D46: lecture position in the course; null for references and unnumbered lectures. */
  lecture_number?: number | null;
  pages?: MaterialPage[];
  source?: MaterialSource;
};
export type PageReview = { status: Exclude<PageStatus, "pending">; note?: string };
export type ConfidenceState = {
  applied_threshold?: number | null;
  override_available?: boolean;
  attempt_number?: number;
  history?: { kind: string; occurred_at: string }[];
  status: "scoring" | "needs_approval" | "awaiting_publication" | "published" | "rejected";
  confidence: number | null;
  scoring_error: string | null;
};
export type ConfidenceConcept = ConfidenceState & { id: string; label: Bilingual; proposal_id?: string };
export type ConfidenceOverview = { threshold: number; concepts: ConfidenceConcept[]; publish_error: string | null };
export type LectureConcept = ConfidenceConcept & { summary: Bilingual | null; pages: number[] };
export type LectureMaterial = { material: Material; concepts: LectureConcept[]; extraction_complete: boolean; publish_error?: string | null };
export type CaseloadStudent = { student_id: string; name: Bilingual; risk?: "none" | "watch" | "at_risk"; reason_code?: string; last_active?: string | null };
export type Caseload = { students: CaseloadStudent[]; next_cursor?: string | null };
export type Locale = "ar" | "en" | "mixed";
export type TutorStyle = "default" | "analogy" | "step_by_step" | "worked_example" | "real_world" | "summary";
/** Phase 4: the learner's chosen level of detail for an explanation. Presentation only. */
export type TutorDetail = "brief" | "standard" | "detailed";
export type TutorRequest = { question: string; locale?: Locale; style?: TutorStyle; purpose?: "document" | "official"; objective_id?: string; structured?: boolean; detail?: TutorDetail };
/** A developer-owned explanation section kind; each section cites authorized course evidence. */
export type ExplanationSectionKind = "key_idea" | "step" | "example" | "common_mistake" | "summary";
export type ExplanationSection = { kind: ExplanationSectionKind; text: string; evidence_ids: string[] };
export type TutorAnswer = {
  answer?: { text?: string; locale?: "ar" | "en"; sections?: ExplanationSection[] };
  citations?: string[];
  refused?: { reason: "out_of_scope" | "injection" | "exam_protected" | "no_evidence" } | null;
};
/** Version 1 non-scored teaching canvas. All text nodes cite the current authorized release. */
export type TeachingCanvas = { kind: "cited_step_flow"; version: 1; nodes: {
  id: string; kind: ExplanationSectionKind; text: string; evidence_ids: string[];
}[]; edges: [number, number][] };
export type TeachingPrimitive = ConnectedTeachingPrimitive;
export type ComposableTeachingCanvas = ConnectedTeachingCanvas;
export type TeachingStrategy = "direct" | "step_by_step" | "worked_example" | "inquiry" | "predict_explain" | "experiment" | "socratic";
export type TeachingNextAction = "explain" | "ask" | "investigate" | "reflect";
export type TeachingResponseInterpretation = "not_assessed" | "understood" | "partially_understood" | "possible_misconception" | "unclear";
export type TeachingSession = {
  id: string; course_id: string; release_id: string; concept_id: string; objective_id: string;
  plan: { kind: ExplanationSectionKind | TeachingPrimitive["kind"]; id: string }[];
  turns: { role: "teacher" | "student" | "system"; kind: string; text: string; citations?: string[]; sections?: ExplanationSection[];
    strategy?: TeachingStrategy; next_action?: TeachingNextAction; response_interpretation?: TeachingResponseInterpretation;
    /** Phase 4: the board this segment drew, kept for recent segments so the timeline can show it again. */
    board?: ComposableTeachingCanvas }[];
  canvas: TeachingCanvas | ComposableTeachingCanvas | Record<string, never>; focus_index: number;
  strategy: "default" | TeachingStrategy;
  presentation_locale?: "ar" | "en"; presentation_detail?: TutorDetail; pending_question?: string;
  next_action?: TeachingNextAction | null;
  waiting: boolean; updated_at: string; check_recommended: boolean;
  /** Phase 3: where the lesson is; the server decides it and which actions it accepts. */
  state?: TeachingState;
  /** An open or just-answered graded checkpoint: an approved bank item, answered through /attempts. */
  checkpoint?: TeachingCheckpoint | null;
  /** Phase 4: reveal steps of the current board the learner has opened, and the board's last step. */
  reveal_step?: number; last_reveal_step?: number;
  /** Phase 5 (D-LS4): developer-built labs the instructor enabled for this concept. */
  labs?: LabId[];
  /** Phase 6 (B7): a prerequisite check offered after repeated errors, or the check the learner is in. */
  detour?: TeachingDetour | null;
};
export type TeachingDetour =
  | { status: "offered"; prerequisite: ConceptState; wrong_answers: number }
  | { status: "active"; episode_id: string; prerequisite: ConceptState };
export type TeachingDetourDecision = "accept" | "decline" | "return";
export type TeachingState = "initializing" | "explaining" | "demonstrating" | "exploring" | "awaiting_response" | "feedback" | "assessing" | "remediating" | "completed";
export type TeachingCheckpoint = { delivery_id: string; answered: boolean; is_correct?: boolean | null; item?: Item; unavailable?: boolean };
export type TeachingActionName = "ask" | "respond" | "continue" | "focus" | "return" | "interact" | "reveal" | "checkpoint" | "complete" | "detour";
export type JobStatus = "queued" | "processing" | "completed" | "failed" | "cancelled";
export type Job = { id: string; kind: string; status: JobStatus; result?: Record<string, unknown> | null; error_code?: string | null; created_at?: string; completed_at?: string | null };
export type BankSettings = {
  kinds: { choice: number; critique: number; open: number; transfer: number };
  difficulty: { easy: number; medium: number; hard: number };
  per_concept: number;
  style_notes?: string;
  exemplars?: string[];
};
export type BankCoverage = { objectives_total?: number; objectives_measurable?: number; drafts_pending?: number; items_approved?: number };
export type BankSection = "practice" | "exam";
export type BankQuestionKind = "choice" | "critique" | "transfer";
export type SavedExamStyle = { style_notes: string; exemplars: string[] };
export type BankStats = {
  total: number; approved: number; pending: number; covered: number;
  by_type: Partial<Record<BankQuestionKind, number>>;
  by_difficulty: Partial<Record<"easy" | "medium" | "hard", number>>;
  by_concept: Record<string, number>;
};
export type BankDashboard = {
  settings: BankSettings;
  coverage: BankCoverage;
  banks: Record<BankSection, BankStats>;
  catalog: BankOptions;
  exam_style: SavedExamStyle | null;
};
export type BankSource = {
  id: string; version_id: string; title: string; page: number | null; section: string | null;
  excerpt: string; language: "ar" | "en"; pdf_available: boolean;
};
export type BankItem = {
  id: string; bank: BankSection; kind: BankQuestionKind; concept_id: string;
  difficulty: "easy" | "medium" | "hard"; stem: Bilingual;
  options: { id: string; label: Bilingual }[];
  key: string; feedback: Bilingual; steps: Bilingual[]; hints: Bilingual[]; sources: BankSource[];
  created_at: string;
};
export type DraftMix = {
  kinds: Omit<BankSettings["kinds"], "open">;
  difficulty: BankSettings["difficulty"];
  per_concept: number;
};
export type BankOptions = {
  concepts: { id: string; label: Bilingual; available: boolean; locations: { lecture_id: string; page: number | null }[] }[];
  lectures: { id: string; title: string; number: number | null }[];
};
export type BankRun = {
  id: string;
  bank?: BankSection;
  running: boolean;
  paused: number;
  concepts: {
    objective_id: string;
    label: Bilingual | null;
    status: JobStatus | "partial" | "paused";
    reasons: string[];
    published: number;
    planned: number;
  }[];
};
export type BankDraftStatus = "draft" | "approved" | "rejected";
export type BankDraft = { id: string; objective_id: string; kind: ItemKind; difficulty?: "easy" | "medium" | "hard"; status: BankDraftStatus; stem: Bilingual; options?: object[]; key?: string };
export type BankReview = { ids: string[]; decision: "approve" | "reject" };
export type BuildCreate = { locale?: "en" | "ar"; document_ids?: string[]; recheck_lecture_id?: string };
export type BuildAction = { action: "cancel" | "retry" };
export type BuildDocument = {
  version_id: string;
  title: string;
  role: "instructor" | "umbrella";
  status: JobStatus;
  completedSteps: number | null;
  error_code?: string | null;
};
export type KnowledgeBuild = {
  id: string;
  status: JobStatus;
  created_at: string;
  documents: BuildDocument[];
  concepts_found: number | null;
  links_found: number | null;
  no_links_reason: "no_concepts" | "no_matching_reference" | "no_supported_links" | "partial_link_extraction" | null;
};
export type BuildHistory = { items: KnowledgeBuild[]; request: Job | null };
export type EdgeType = "prerequisite" | "related" | "optional_bridge" | "is_a" | "part_of" | "used_in" | "solves";
export type EdgeReview = { proposal_id: string; accept: { from: string; to: string; type?: EdgeType }[]; resolutions?: Record<string, string>; reject_concepts?: string[] };
export type GraphRelease = { release_id?: string; published_at?: string; concepts?: { id: string; label: Bilingual; evidence_ids?: string[]; /** Instructors only: "foundation" for a concept the course builds on. */ scope?: "course" | "foundation"; /** Instructors only: the course that teaches an imported concept. */ imported_from?: string }[]; edges?: { from: string; to: string; type?: string; evidence_ids?: string[]; origin?: string }[] };
export type Announcement = { id: string; title: Bilingual; body: Bilingual; created_at?: string; priority?: "high" | "medium" | "low" };

export type Dashboard = { course_id: string; students: number; objectives: { objective_id: string; title: Bilingual; mean_mastery: number; bands: Record<string, number> }[]; at_risk: { student_id: string; name: Bilingual; reason_code: string }[]; scope_misses?: ScopeMisses };
/** D44(5): refused tutor questions, numbers only. */
export type ScopeMisses = { total: number; last_7_days: number; by_reason: { no_evidence: number; out_of_scope: number } };
export type ConceptDetailData = { objective: { id: string; title: Bilingual; prerequisite_ids?: string[]; measurable?: boolean }; bands: Record<string, number>; common_wrong_options: { item_id: string; option_id: string; count: number }[] };

export type GraphProposal = { proposal_id: string | null; build_job_id: string | null; concepts: { id: string; label: Bilingual; evidence_ids: string[] }[]; edges: { id: string; from_concept: string; to_concept: string; kind: string; status: "proposed" | "kept" | "dropped"; evidence_ids: string[] }[]; /** Why automatic publication failed (a cycle, a concept without evidence); null once published. */ publish_error?: string | null };

export type ExamPlan = { name: string; date: string; concepts: { concept_id: string; weight: number }[] };
export type ExamConcept = { concept_id: string; title: Bilingual; questions: number };
export type Readiness = {
  exam_id?: string; readiness?: number | null; score?: number | null; days_left?: number | null;
  questions_available?: number; planned_questions?: number; covered_weight?: number;
  assessed_weight?: number; total_weight?: number;
  concepts?: ExamConcept[];
  by_concept?: (ExamConcept & { score: number | null; weight: number })[];
};
export type SurveyAnswers = Record<"usefulness" | "trust" | "language" | "ease" | "hints" | "map" | "pace" | "recommend", number>;

export type AdvisorStudentView = { student_id: string; name: Bilingual; risk: string; reasons: { kind: string; value?: number; objective_id?: string | null; label?: Bilingual | null }[]; last_active?: string | null; courses: { course_id: string; term?: AcademicTerm | null; readiness?: number; objectives?: { objective_id: string; label?: Bilingual; p_mastery?: number; status?: string }[] }[]; notes: { note_id: string; course_id: string; body: string; created_at: string }[] };

/** T-12 learning page (D43). Bands, warning levels and actions are decided by the backend only. */
export type EvidenceBand = "not_assessed" | "insufficient_evidence" | "developing" | "mastered";
export type ConceptState = { concept_id: string; objective_id: string; label: Bilingual; p_mastery: number; n_evidence: number; evidence_band: EvidenceBand };
export type ConceptNodeState = "completed" | "locked" | "available";
/** A sub-concept occurrence under one top-level concept. A shared sub-concept (several parents) is the same
 * concept everywhere it appears: same id, objective, evidence and state; only `parent_id` (this occurrence's context) differs. */
export type SubConcept = ConceptState & { state: ConceptNodeState; parent_id?: string; depth?: number; parent_ids?: string[]; shared?: boolean };
/** `sub_concept_coverage` is derived progress (mastered sub-concepts, each once), not verified mastery of the concept itself. */
/** `taught_in`: for a foundation concept, the course that teaches it, when the student is enrolled there. */
export type StructureNode = ConceptState & { state: ConceptNodeState; scope: "course" | "foundation" | null; prerequisite_ids: string[]; sub_concepts: SubConcept[]; sub_concept_coverage?: { mastered: number; total: number }; taught_in?: { course_id: string; title: Bilingual } };
export type SessionType = "lecture" | "tutorial" | "lab";
export type LearningStructure = { release_id: string; recent_practice_objective_id?: string | null; lectures: { key: string; title: string; session_type?: SessionType; academic_order?: number | null; concepts: StructureNode[] }[]; unassigned: StructureNode[] };
export type WarningLevel = "significant" | "minor" | "low_confidence";
export type RecommendedAction = "proceed" | "learn_with_support" | "collect_evidence" | "diagnostic_first" | "remediate";
export type ReadinessPrerequisite = ConceptState & { depth: 1 | 2; via: string | null; warning_level: WarningLevel | null };
export type LearningReadiness = {
  target: ConceptState;
  prerequisites: ReadinessPrerequisite[];
  warning_level: WarningLevel | null;
  recommended_action: RecommendedAction;
  remediation_target: ConceptState | null;
  reason_code: string;
  reason: string;
  can_proceed: true;
};
export type NextActivityKind = "practice" | "prerequisite_check" | "remediation" | "explanation";
export type NextActivity = {
  objective_id: string;
  concept_id: string;
  label: Bilingual;
  activity: NextActivityKind;
  reason_code: string;
  reason: string;
  needs_prerequisite_check: boolean;
  remediation_required: boolean;
  can_proceed: true;
  original_target: ConceptState;
  reactive: boolean;
};
export type WarningDecision = "shown" | "diagnostic_started" | "overridden";
export type PrerequisiteWarningRequest = { target_objective_id: string; prerequisite_objective_id: string; decision: WarningDecision; client_sequence: number };
export type PrerequisiteWarningResult = { event_id: string; warning_level: WarningLevel; duplicate: boolean };
/** Phase 5: a durable prerequisite check (diagnosis, remediation, reassessment) for one original target. */
export type DiagnosisStage = "diagnosing" | "remediating" | "reassessing" | "closed";
export type DiagnosisEpisode = {
  id: string;
  target: ConceptState;
  prerequisite: ConceptState;
  parent_id: string | null;
  depth: 1 | 2;
  trigger: "proactive" | "reactive";
  stage: DiagnosisStage;
  outcome: "confirmed" | "cleared" | "inconclusive" | null;
  reassessment: "cleared" | "not_cleared" | "inconclusive" | null;
  exit_reason: "learner_exit" | "release_changed" | null;
  answers: Record<Exclude<DiagnosisStage, "closed">, number>;
  nested_candidates: ConceptState[];
  policy_version: string;
  created_at: string;
  closed_at: string | null;
};
export type DiagnosisList = { active: DiagnosisEpisode | null; episodes: DiagnosisEpisode[] };
export type DiagnosisStart = { target_objective_id: string; prerequisite_objective_id: string; trigger?: "proactive" | "reactive"; parent_id?: string };
export type DiagnosisAction = "evaluate" | "reassess" | "exit";
export type ExplanationShownRequest = { job_id: string; objective_id: string; style: TutorStyle; regenerated?: boolean; client_sequence: number };
/** Phase 8 (B9): Learning Studio events. Ids and fixed choices only: no text, no duration. Kept only while the server enables them. */
export type LabAction = "opened" | "used" | "asked";
export type StudioEvent =
  | { event_type: "teaching_checkpoint"; teaching_session_id: string; delivery_id: string }
  | { event_type: "lab_interaction"; teaching_session_id: string; lab_id: string; action: LabAction }
  | { event_type: "preference_changed"; preference: "style" | "detail" | "language"; value: string };
export type StudioEventResult = { recorded: boolean; event_id?: string; duplicate?: boolean };
export type ExplanationShownResult = { event_id: string; duplicate: boolean };

/** GET /me/roadmap: the student's assigned published curriculum. Academic status is never mastery. */
export type RoadmapCourseStatus = "completed" | "enrolled" | "not_enrolled";
export type RoadmapCourseKind = "course" | "elective" | "internship" | "project" | "elective_option";
export type RoadmapCourse = {
  code: string;
  title: string;
  kind: RoadmapCourseKind;
  credit_hours: number | null;
  contact_hours: number | null;
  workload: number | null;
  lecture: number | null;
  tutorial: number | null;
  lab: number | null;
  description: string | null;
  prerequisites: string[];
  dependents: string[];
  status: RoadmapCourseStatus;
  academic_record: { status: "completed" | "failed" | "withdrawn"; term: string } | null;
  /** Only for a linked course the student is enrolled in; null otherwise. */
  course_id: string | null;
  knowledge_map: boolean;
};
export type RoadmapLevel = { level: number; label: string; terms: { label: string; courses: RoadmapCourse[] }[]; courses: RoadmapCourse[] };
export type RoadmapElectiveGroup = { code: string; title: string; select: number | null; options: RoadmapCourse[]; chosen: string[] };
export type Roadmap =
  | { state: "no_curriculum" }
  | {
      state: "ready";
      curriculum: { major_id: string; major_name: Bilingual | null; program_title: string | null; version: number; label: string };
      levels: RoadmapLevel[];
      elective_groups: RoadmapElectiveGroup[];
    };

// Student dashboard, Learning Analytics (GET /me/learning/*). Bands are the D43 evidence bands.
export type BandCounts = Record<EvidenceBand, number>;
export type DashboardCourse = { course_id: string; title: Bilingual; published: boolean; release_id: string | null };
export type LearningHistory = {
  timezone: "Africa/Cairo";
  scope: "current_published_release";
  courses: DashboardCourse[];
  weeks: { week_start: string; bands: BandCounts; total: number }[];
  insufficient_history: boolean;
};
export type LearningActivity = {
  timezone: "Africa/Cairo";
  days: { date: string; answers: number; hints: number; explanations: number; total: number }[];
  weeks: { week_start: string; active_days: number; answers: number; hints: number; explanations: number }[];
  active_days: number;
  streak: { current_days: number; qualifying_dates: string[] };
};
export type LearningOverviewCourse = DashboardCourse & {
  bands: BandCounts;
  total: number;
  lectures: { key: string | null; title: string | null; session_type: string | null; bands: BandCounts; total: number }[];
  focus: { concept_id: string; objective_id: string; label: Bilingual; evidence_band: EvidenceBand; n_evidence: number }[];
  /** Phase 6: prerequisite gaps from diagnosis episodes only; unassessed concepts never appear. */
  gaps: PrerequisiteGap[];
};
type GapConcept = { concept_id: string; objective_id: string; label: Bilingual; evidence_band: EvidenceBand };
export type PrerequisiteGap = {
  episode_id: string; status: "suspected" | "confirmed" | "pending_reassessment"; stage: DiagnosisStage; open: boolean;
  target: GapConcept; prerequisite: GapConcept; updated_at: string; href: string;
};
/** Phase 6: a saved learning place, validated by the server against the current published release. */
export type LearningStepName = "explanation" | "understanding_check";
type SavedPlace = { lecture_key: string; concept_id: string; step: LearningStepName; updated_at: string };
export type ResumeDestination = (SavedPlace & {
  status: "available"; lecture_title: string; href: string; release_changed: boolean;
  concept: { concept_id: string; objective_id: string; label: Bilingual };
  intervention: { episode_id: string; stage: DiagnosisStage; prerequisite: Bilingual | null } | null;
}) | (SavedPlace & {
  status: "unavailable"; reason: "not_published" | "session_unavailable" | "concept_unavailable"; lecture_title?: string; fallback_href: string;
});
export type LearningPositions = { resume: ResumeDestination | null; sessions: Record<string, ResumeDestination> };
export type SavePosition = { lecture_key: string; concept_id: string; via_concept_id?: string | null; step?: LearningStepName };
type SummaryConcept = ConceptState;
export type SessionSummary = {
  lecture: { key: string; title: string; session_type: string };
  release_id: string; total: number;
  covered: SummaryConcept[]; assessed: SummaryConcept[]; mastered: SummaryConcept[]; not_assessed: SummaryConcept[];
  unresolved_gaps: { episode_id: string; target: SummaryConcept; prerequisite: SummaryConcept; stage: DiagnosisStage; open: boolean; pending_reassessment: boolean; href: string }[];
  pending_reassessment: SessionSummary["unresolved_gaps"];
  recommended_actions: { kind: "continue_check" | "review_prerequisite" | "practice" | "check_understanding"; concept: SummaryConcept; prerequisite: SummaryConcept | null; href: string }[];
  /** No approved activity-completion policy exists: a session is never reported complete. */
  completion: { status: "not_recorded"; policy: null };
};
export type LearningOverview = {
  summary: {
    mastery: { value: number | null; assessed_concepts: number };
    mastered_concepts: number;
    coverage: { assessed: number; total: number; ratio: number | null };
  };
  courses: LearningOverviewCourse[];
};
export type LearningQuery = { course_id?: string; weeks?: number };

/** GET /me/planner: published academic activities of the student's active courses (apps/academics). */
export type ActivityKind = "assignment" | "quiz" | "exam" | "practical";
export type ActivityDelivery = "file_submission" | "online_attempt" | "offline";
export type ActivityAvailability = "upcoming" | "open" | "late" | "closed";
export type PlannerItem = {
  id: string;
  course_id: string;
  course: { id: string; title: Bilingual | null };
  kind: ActivityKind;
  exam_type: "midterm" | "final" | "other" | null;
  delivery: ActivityDelivery;
  title: Bilingual;
  opens_at: string | null;
  due_at: string;
  /** Effective closing time: `due_at` when no late window. */
  closes_at: string;
  availability: ActivityAvailability;
  late_until: string | null;
  time_limit_minutes: number | null;
  attempt_limit: number | null;
  assistance_mode: "standard" | "guided" | "strict";
  actionable: boolean;
};
export type AdaptivePlanItem = {
  id: string;
  course_id: string;
  course: { id: string; title: Bilingual | null };
  objective_id: string;
  title: Bilingual;
  activity: "practice";
  reason_code: string;
  status: "active";
  week_start: string;
  destination: { type: "practice"; course_id: string; objective_id: string; href: string };
};
export type Planner = {
  timezone: string;
  week_start: string;
  generated_at: string;
  from: string;
  to: string;
  items: PlannerItem[];
  adaptive_items: AdaptivePlanItem[];
};
export type PlannerQuery = { from?: string; to?: string; course_id?: string; view?: "all" | "attention"; limit?: number };

/** Instructor view of an activity (GET/POST/PATCH /courses/{courseId}/activities). */
export type ActivityStatus = "draft" | "published" | "archived";
export type AssistanceMode = "standard" | "guided" | "strict";
export type Activity = {
  id: string;
  course_id: string;
  kind: ActivityKind;
  exam_type: "midterm" | "final" | "other" | null;
  delivery: ActivityDelivery;
  title: Bilingual;
  instructions: Bilingual;
  status: ActivityStatus;
  published_at: string | null;
  opens_at: string | null;
  due_at: string | null;
  closes_at: string | null;
  time_limit_minutes: number | null;
  attempt_limit: number | null;
  navigation: "free" | "sequential" | null;
  allow_resubmission: boolean;
  assistance_mode: AssistanceMode;
  assistance_scope: "course" | "all_courses";
  approved_resources: unknown[];
  answer_release: "never" | "after_close";
  session_key: string | null;
  policy_version: number;
  created_at: string;
  updated_at: string;
};
export type ActivityInput = Partial<Pick<Activity,
  "kind" | "exam_type" | "delivery" | "title" | "instructions" | "opens_at" | "due_at" | "closes_at" | "time_limit_minutes"
  | "attempt_limit" | "navigation" | "allow_resubmission" | "assistance_mode">> & { policy_confirmed?: boolean };

/** D-LS4: lab ids are the developer-built registry in Notch-Demo/shared/labs. */
export type LabId = "function-derivative" | "activation-gradient";
export type LabSettings = {
  labs: { id: LabId; title: { en: string; ar: string } }[];
  concepts: { concept_id: string; label: { en: string; ar: string }; labs: LabId[] }[];
};
