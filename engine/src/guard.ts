/**
 * D23 key denylist, applied to what the engine writes into `records` (D34). Same list as
 * apps/reference/schemas.py DENIED_KEYS: exact keys, case-insensitive, at any depth.
 */
const DENIED = new Set(
  ["elapsedMs", "elapsed_ms", "email", "university_email", "learner_id", "learnerId", "user_id", "userId",
   "student_id", "studentId", "password"].map((k) => k.toLowerCase()),
);

export function deniedKeys(value: unknown, path = "$"): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => deniedKeys(v, `${path}[${i}]`));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([key, v]) => [
      ...(DENIED.has(key.toLowerCase()) ? [`${path}.${key}`] : []),
      ...deniedKeys(v, `${path}.${key}`),
    ]);
  return [];
}
