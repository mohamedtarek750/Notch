/** Candidate integration ports v1. These are not live HTTP responses. Existing wire types stay in api-types. */
import type { ConceptState, Item, LearningReadiness, LearningStructure, Me, NextActivity, TutorRequest } from "./api-types";

export type ReleasedObjective = {
  courseId: string;
  releaseId: LearningStructure["release_id"];
  objectiveId: ConceptState["objective_id"];
  lectureKey: string | null;
};

export type LearningIntelligence = {
  objective: ReleasedObjective;
  knowledge: ConceptState;
  readiness: LearningReadiness;
  next: NextActivity;
};

export type Diagnosis =
  | { status: "recommended"; target: ReleasedObjective; prerequisite: ReleasedObjective }
  | { status: "active"; episodeId: string; target: ReleasedObjective; prerequisite: ReleasedObjective; depth: 1 | 2 }
  | { status: "finished"; episodeId: string; target: ReleasedObjective; outcome: "CONFIRMED" | "CLEARED" | "INCONCLUSIVE" }
  | { status: "exited"; episodeId: string; target: ReleasedObjective };
export type Remediation = {
  episodeId: string;
  originalTarget: ReleasedObjective;
  currentTarget: ReleasedObjective;
  depth: 1 | 2;
  reassessment: "pending" | "resolved" | "unresolved";
};
export type EpisodePractice = { episodeId: string; objective: ReleasedObjective; item: Item };

export type WorkspacePreferences = {
  saved: NonNullable<Me["preferences"]>;
  session: Pick<NonNullable<Me["preferences"]>, "presentation"> & { tutorStyle?: TutorRequest["style"] };
};
export type ReleasedContentRef = { objective: ReleasedObjective; revisionId: string };
export type ActivityConfiguration<T extends string, C> = {
  template: T;
  templateVersion: number;
  content: ReleasedContentRef;
  configuration: C;
  evidencePolicy: "exploration_only";
};
export type ActivityResume<State> = {
  instanceId: string;
  activity: ReleasedContentRef;
  stateVersion: number;
  state: State;
};
/** Server-derived correlation only. Exploration must not produce this evidence. */
export type PresentationEffectiveness = {
  content: ReleasedContentRef;
  subsequentIndependentAttemptId: string;
};
/** Composed application context. The server resolves the learner from the authenticated request. */
export type WorkspaceContext = LearningIntelligence & {
  sessionId: string;
  preferences: WorkspacePreferences;
  diagnosis?: Diagnosis;
  remediation?: Remediation;
  tutorPurpose: "official";
};
export type StudentSource =
  | { status: "unavailable" }
  | { status: "available"; citationId: string; title?: string; excerpt?: string; page?: number; documentAvailable: boolean };
export type WorkspaceState<T> =
  | { status: "loading" }
  | { status: "ready"; value: T }
  | { status: "denied" | "unavailable" | "stale" | "offline" }
  | { status: "error"; retryable: boolean };
