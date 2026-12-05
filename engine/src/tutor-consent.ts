import { SourceError } from "./reference";

/** Call for each provider operation, including embeddings and retried jobs. */
export async function withTutorConsent<T>(
  verify: () => Promise<boolean>,
  operation: () => Promise<T>,
): Promise<T> {
  let allowed: boolean;
  try {
    allowed = await verify();
  } catch {
    throw new SourceError("consent_unavailable", 503);
  }
  if (allowed !== true) throw new SourceError("consent_required", 403);
  return operation();
}
