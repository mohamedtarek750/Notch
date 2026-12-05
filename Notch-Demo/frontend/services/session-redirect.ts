/** Redirect only portal API session failures; login and logout failures remain visible to the caller. */
export function redirectExpiredSession(status: number, apiPath: string) {
  if (status !== 401 || apiPath === "/auth/login" || apiPath === "/auth/logout" || typeof window === "undefined") return;
  if (/^\/(student|advisor|instructor|admin)(\/|$)/.test(window.location.pathname)) window.location.replace("/login");
}
