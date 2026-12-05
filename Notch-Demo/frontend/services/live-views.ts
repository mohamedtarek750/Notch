import type { Material, Me, Role } from "./api-types";

/** Where each role lands after signing in (advisors never reach instructor screens). */
export function homeFor(role: Role | "admin"): string {
  return role === "admin" ? "/admin" : role === "instructor" ? "/instructor" : role === "advisor" ? "/advisor/ad2" : "/student";
}

/** Courses the account holds in exactly one role, with the instructor flags from /me. */
export function courseAccess(me: Me, role: Role) {
  return me.role === role ? me.courses.filter(course => course.access_role === role).map(course => ({ ...course, can_review: !!course.can_review, can_publish: !!course.can_publish })) : [];
}

/** Pages still waiting for an instructor decision, in material order. */
export function reviewQueue(materials: Material[]) {
  return materials.flatMap(material => (material.pages ?? []).filter(page => page.status === "pending").map(page => ({ material, page })));
}
