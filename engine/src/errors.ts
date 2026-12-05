import { AppError, SourceError } from "./reference";

/** The job was cancelled by Django, or its lease was lost to another worker. */
export class Stopped extends Error {
  constructor() {
    super("stopped");
  }
}

export type Failure = { code: string; message: string; retry: boolean };

const SOURCE_CODES: Record<string, [string, boolean]> = {
  consent_required: ["consent_required", false],
  consent_unavailable: ["consent_unavailable", true],
  rate_limited: ["budget_exceeded", false],
  provider_quota: ["provider_quota", true],
  provider_busy: ["provider_unavailable", true],
  provider_slow: ["provider_unavailable", true],
  provider_unavailable: ["provider_unavailable", true],
  provider_key: ["provider_unavailable", false],
  provider_rejected: ["provider_unavailable", false],
  provider_unconfigured: ["provider_unavailable", false],
  invalid_output: ["invalid_result", true],
  insufficient_evidence: ["evidence_missing", false],
  umbrella_required: ["evidence_missing", false],
  source_missing: ["evidence_missing", false],
  stale_source: ["invalid_request", false],
  // material_import (engine-payloads.md): unsupported_type, parse_failed, too_many_pages
  unsupported_file: ["unsupported_type", false],
  invalid_pdf: ["parse_failed", false],
  parse_failed: ["parse_failed", false],
  file_size: ["parse_failed", false], // the reference parser's own 3.5 MB limit (MAX_FILE)
  too_many_pages: ["too_many_pages", false],
  invalid_review: ["invalid_request", false],
  permission_required: ["invalid_request", false],
  revision_required: ["invalid_request", false],
  forbidden: ["forbidden", false],
};

/**
 * Map a reference error to an `error_code` (engine-payloads.md "Failure codes"). `message` is the
 * reference's own code word, never an error text: provider messages and document text stay out
 * of the job row.
 */
export function failure(error: unknown): Failure {
  if (error instanceof SourceError) {
    const [code, retry] = SOURCE_CODES[error.code] ?? ["internal_error", false];
    return { code, message: error.code, retry };
  }
  if (error instanceof AppError)
    return { code: error.status === 403 ? "forbidden" : "invalid_request", message: error.code, retry: false };
  if ((error as Error)?.name === "ZodError") return { code: "invalid_request", message: "reference_input", retry: false };
  if (error instanceof Error && error.message === "invalid_result")
    return { code: "invalid_result", message: "engine_result", retry: false };
  return { code: "internal_error", message: (error as Error)?.name ?? "error", retry: false };
}
