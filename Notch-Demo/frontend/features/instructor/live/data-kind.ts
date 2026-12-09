/** Screens fed by the Django API in live mode get a "Real data" banner; mixed screens mark each section
 * themselves; every other screen keeps its demo content under a "Simulated" banner. */
const REAL = [
  /^\/instructor\/concepts\/[^/]+$/,
  /^\/instructor\/courses(\/[^/]+(\/[^/]+)?)?$/,
  /^\/instructor\/courses\/[^/]+\/coursework\/create$/,
  /^\/instructor\/approvals$/,
  /^\/instructor\/graph$/,
  /^\/instructor\/question-bank$/,
];
const MIXED = [/^\/instructor$/, /^\/instructor\/dashboard$/, /^\/instructor\/settings$/, /^\/instructor\/semester(?:\/lectures\/[^/]+)?$/, /^\/instructor\/coursework$/];

export function instructorDataKind(path: string): "real" | "simulated" | null {
  return REAL.some(re => re.test(path)) ? "real" : MIXED.some(re => re.test(path)) ? null : "simulated";
}
