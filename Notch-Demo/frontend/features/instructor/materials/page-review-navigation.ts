import type { MaterialPage } from "@/services/api-types";

export function materialSourceUrl(courseId: string, materialId: string) {
  return `/api/v1/courses/${encodeURIComponent(courseId)}/materials/${encodeURIComponent(materialId)}/source`;
}

export function boundedPage(page: number, count: number) {
  return Math.min(Math.max(page, 1), count);
}

export function nextPendingPage(pages: MaterialPage[], after: number) {
  const pending = pages.filter(page => page.page !== after && page.status === "pending");
  return pending.find(page => page.page > after) ?? pending[0];
}
