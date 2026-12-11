/** Learning Studio labs (D-LS4): developer-built, pure and deterministic simulators.
 * A lab is referenced only by its registry id and bounded parameters; nothing here is generated or executed
 * from model output. An instructor enables a lab per concept; the browser runs it locally. */

export type Words = { en: string; ar: string };
export type NumberParam = { name: string; label: Words; kind: "number"; min: number; max: number; step: number; default: number };
export type ChoiceParam = { name: string; label: Words; kind: "choice"; options: { value: string; label: Words }[]; default: string };
export type LabParam = NumberParam | ChoiceParam;
export type LabParams = Record<string, number | string>;
export type Point = [number, number];
export type Series = { id: string; label: Words; points: Point[] };
export type LabFrame = {
  /** Curves drawn for this frame; points are finite and bounded. */
  series: Series[];
  /** Highlighted points (for example the tangent point or the current weight). */
  markers: { label: Words; point: Point }[];
  /** Numbers shown beside the drawing, in order. */
  readings: { label: Words; value: number }[];
};
export type Lab = {
  id: LabId;
  title: Words;
  summary: Words;
  params: LabParam[];
  run: (params: LabParams) => LabFrame[];
  describe: (frame: LabFrame, index: number, locale: "en" | "ar") => string;
};

export const LAB_IDS = ["function-derivative", "activation-gradient"] as const;
export type LabId = typeof LAB_IDS[number];
const LIMIT = 1e6;

/** Parameters clamped to their declared bounds and snapped to their step; unknown keys are dropped. */
export function normalizeParams(params: LabParam[], raw: Record<string, unknown> = {}): LabParams {
  const output: LabParams = {};
  for (const param of params) {
    const value = raw[param.name];
    if (param.kind === "choice") {
      output[param.name] = param.options.some(option => option.value === value) ? value as string : param.default;
    } else {
      const number = typeof value === "number" && Number.isFinite(value) ? value : param.default;
      const clamped = Math.min(param.max, Math.max(param.min, number));
      const snapped = param.min + Math.round((clamped - param.min) / param.step) * param.step;
      output[param.name] = Number(Math.min(param.max, snapped).toFixed(6));
    }
  }
  return output;
}

export const round = (value: number, digits = 4) => Number(value.toPrecision(digits));
export const bounded = (value: number) => Number.isFinite(value) ? Math.max(-LIMIT, Math.min(LIMIT, value)) : 0;
export function sample(from: number, to: number, count: number, f: (x: number) => number): Point[] {
  return Array.from({ length: count }, (_, i) => {
    const x = from + (to - from) * i / (count - 1);
    return [round(x, 6), round(bounded(f(x)), 6)] as Point;
  });
}
export const format = (value: number, locale: "en" | "ar") =>
  new Intl.NumberFormat(locale === "ar" ? "ar-EG" : "en", { maximumSignificantDigits: 4 }).format(value);
