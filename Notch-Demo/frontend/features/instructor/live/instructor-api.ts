import { ApiError } from "@/services/api-client";
import { isLiveMode } from "@/services/api-mode";
import type { Activity, ActivityInput, Bilingual, Material, Page, SessionType } from "@/services/api-types";

/**
 * Instructor endpoints from docs/backend/openapi.yaml that the shared API client does not
 * expose yet (multipart upload, announcements). Same
 * transport rules as services/api-client.ts: same-origin /api/v1, CSRF header on writes,
 * no caching, no automatic retries. Candidates to move into the shared client.
 */
function csrfToken(): string {
  if (typeof document === "undefined") return "";
  const raw = document.cookie.split(";").map(c => c.trim()).find(c => c.startsWith("csrftoken="))?.slice("csrftoken=".length);
  if (!raw) return "";
  try { return decodeURIComponent(raw); } catch { return ""; }
}

async function requestHeaders(method: string) {
  if (!isLiveMode()) throw new Error("API requests are disabled in demo mode.");
  const headers = new Headers({ Accept: "application/json" });
  if (method !== "GET") {
    if (!csrfToken()) await fetch("/api/v1/auth/csrf", { credentials: "same-origin", cache: "no-store" });
    const token = csrfToken();
    if (!token) throw new ApiError(403, "csrf", "CSRF cookie is unavailable. Check the same-site API connection and retry.");
    headers.set("X-CSRFToken", token);
  }
  return headers;
}

function responseData<T>(status: number, payload: { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null): T {
  if (status === 204) return undefined as T;
  if (status < 200 || status >= 300) {
    const error = payload?.error;
    throw new ApiError(status, typeof error?.code === "string" ? error.code : "request_failed", typeof error?.message === "string" ? error.message : `Request failed (${status}).`, error?.details);
  }
  return payload as T;
}

async function send<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const headers = await requestHeaders(method);
  let payloadBody: BodyInit | undefined;
  if (body instanceof FormData) payloadBody = body;
  else if (body !== undefined) { headers.set("Content-Type", "application/json"); payloadBody = JSON.stringify(body); }
  const response = await fetch(`/api/v1${path}`, { method, headers, credentials: "same-origin", cache: "no-store", body: payloadBody });
  return responseData<T>(response.status, await response.json().catch(() => null));
}

/** XMLHttpRequest reports bytes actually sent, including the multipart envelope. */
async function uploadWithProgress(path: string, form: FormData, onProgress: (percent: number) => void) {
  const headers = await requestHeaders("POST");
  return new Promise<Material>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.upload.addEventListener("progress", event => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(100, Math.floor(100 * event.loaded / event.total)));
    });
    xhr.addEventListener("load", () => {
      try { resolve(responseData<Material>(xhr.status, xhr.response)); }
      catch (error) { reject(error); }
    });
    xhr.addEventListener("error", () => reject(new TypeError("Network error during upload.")));
    xhr.addEventListener("abort", () => reject(new DOMException("Upload aborted.", "AbortError")));
    xhr.open("POST", `/api/v1${path}`);
    headers.forEach((value, name) => xhr.setRequestHeader(name, value));
    xhr.responseType = "json";
    xhr.send(form);
  });
}

const course = (id: string) => `/courses/${encodeURIComponent(id)}`;

/** `session_type` (lecture files only): omitted, a revision keeps its original's type and a new file is a lecture. */
export type MaterialUpload = { file: File; kind: "lecture" | "umbrella"; title: string; locale?: "en" | "ar"; revision_of?: string; lecture_number?: number; session_type?: SessionType };
export type Announcement = { id: string; title: Bilingual; body: Bilingual; created_at?: string; priority?: "high" | "medium" | "low" };

export const instructorApi = {
  upload: (courseId: string, input: MaterialUpload, onProgress?: (percent: number) => void) => {
    const form = new FormData();
    form.set("file", input.file);
    form.set("kind", input.kind);
    form.set("title", input.title);
    if (input.locale) form.set("locale", input.locale);
    if (input.revision_of) form.set("revision_of", input.revision_of);
    if (input.lecture_number !== undefined) form.set("lecture_number", String(input.lecture_number));
    if (input.session_type) form.set("session_type", input.session_type);
    const path = `${course(courseId)}/materials`;
    return onProgress ? uploadWithProgress(path, form, onProgress) : send<Material>(path, "POST", form);
  },
  /** D46: set or clear a lecture's number (409 lecture_number_taken / not_a_lecture). */
  setLectureNumber: (courseId: string, materialId: string, lectureNumber: number | null) =>
    send<Material>(`${course(courseId)}/materials/${encodeURIComponent(materialId)}`, "PATCH", { lecture_number: lectureNumber }),
  announcements: (courseId: string, cursor?: string) => send<Page<Announcement>>(`${course(courseId)}/announcements${cursor ? `?${new URLSearchParams({ cursor })}` : ""}`),
  announce: (courseId: string, input: { title: Bilingual; body: Bilingual }) => send<void>(`${course(courseId)}/announcements`, "POST", input),
  /** Every activity of the course, drafts included, following the cursor. */
  activities: async (courseId: string) => {
    const items: Activity[] = [];
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ limit: "200", ...(cursor ? { cursor } : {}) });
      const page: Page<Activity> = await send<Page<Activity>>(`${course(courseId)}/activities?${query}`);
      items.push(...page.items);
      cursor = page.next_cursor ?? null;
    } while (cursor);
    return items;
  },
  createActivity: (courseId: string, input: ActivityInput) => send<Activity>(`${course(courseId)}/activities`, "POST", input),
  updateActivity: (courseId: string, id: string, input: ActivityInput) => send<Activity>(`${course(courseId)}/activities/${encodeURIComponent(id)}`, "PATCH", input),
  /** Publishing confirms the activity's policy explicitly (Strict spec §4). */
  publishActivity: (courseId: string, id: string) => send<Activity>(`${course(courseId)}/activities/${encodeURIComponent(id)}/publish`, "POST", { policy_confirmed: true }),
  unpublishActivity: (courseId: string, id: string) => send<Activity>(`${course(courseId)}/activities/${encodeURIComponent(id)}/unpublish`, "POST"),
  archiveActivity: (courseId: string, id: string) => send<Activity>(`${course(courseId)}/activities/${encodeURIComponent(id)}/archive`, "POST"),
};

/** Plain-language message for an API failure (no raw payload). */
export function apiErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Your session has expired. Sign in again.";
    if (error.status === 403) return "Your course role does not allow this action.";
    if (error.status === 404) return "The server does not offer this action yet (404).";
    if (error.status === 413) return "The file is too large.";
    const details = error.details ? Object.values(error.details).flat().filter(v => typeof v === "string").join(" ") : "";
    return `${error.message}${details ? ` ${details}` : ""}`;
  }
  return "The request could not be completed. Check your connection and retry.";
}
