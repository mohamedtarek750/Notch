// The reference server modules the engine runs in place (D3, engine-jobs.md). Imported, never copied.
export { AppError } from "../../reference/tilwa/src/server/errors";
export {
  SourceError,
  importCustomLecture,
  importUmbrella,
  majorCourses,
} from "../../reference/tilwa/src/server/sources";
export {
  GeminiGateway,
  geminiGenerationAttempts,
  geminiHttpOptions,
  SEMANTIC_IN_SCOPE,
  SYSTEM_POLICY,
  budgetLimits,
  isEducational,
  isInjection,
  ladderStep,
  providerError,
  prepareStaffGeneration,
  publishedGraph,
  retrieveEvidence,
  saveTrace,
  validateAnswer,
  type ModelGateway,
  type ModelRequest,
} from "../../reference/tilwa/src/server/ai";
export { db } from "../../reference/tilwa/src/server/db";
export { authorizeCourse, type AuthContext, type Role } from "../../reference/tilwa/src/server/auth";
export { changeJob, drainCourse } from "../../reference/tilwa/src/server/build-jobs";
export { extractStep } from "../../reference/tilwa/src/server/prerequisites";
export { generateBank } from "../../reference/tilwa/src/server/question-bank";
export { SPARSE_PAGE_CHARS, transcribeSparsePages } from "../../reference/tilwa/src/server/ocr";
