import { bounded, format, normalizeParams, round, sample, type Lab, type LabParams } from "./index";

/** Applied Mathematics: a function, its tangent at x0, and secant slopes that approach the derivative as h halves. */
type Family = "polynomial" | "sine" | "exponential";
function rule(family: Family, a: number, b: number, c: number) {
  switch (family) {
    case "sine": return { f: (x: number) => a * Math.sin(b * x) + c, d: (x: number) => a * b * Math.cos(b * x) };
    case "exponential": return { f: (x: number) => a * Math.exp(b * x / 2) + c, d: (x: number) => a * b / 2 * Math.exp(b * x / 2) };
    default: return { f: (x: number) => a * x * x + b * x + c, d: (x: number) => 2 * a * x + b };
  }
}

export const functionDerivativeLab: Lab = {
  id: "function-derivative",
  title: { en: "Function and derivative explorer", ar: "مستكشف الدالة والمشتقة" },
  summary: {
    en: "Move the point and shrink h: the secant slope approaches the tangent slope, the derivative.",
    ar: "حرّك النقطة وصغّر h: يقترب ميل القاطع من ميل المماس، أي المشتقة.",
  },
  params: [
    { name: "family", label: { en: "Function", ar: "الدالة" }, kind: "choice", default: "polynomial", options: [
      { value: "polynomial", label: { en: "a·x² + b·x + c", ar: "a·x² + b·x + c" } },
      { value: "sine", label: { en: "a·sin(b·x) + c", ar: "a·sin(b·x) + c" } },
      { value: "exponential", label: { en: "a·e^(b·x/2) + c", ar: "a·e^(b·x/2) + c" } },
    ] },
    { name: "a", label: { en: "a", ar: "a" }, kind: "number", min: -3, max: 3, step: 0.5, default: 1 },
    { name: "b", label: { en: "b", ar: "b" }, kind: "number", min: -3, max: 3, step: 0.5, default: 0 },
    { name: "c", label: { en: "c", ar: "c" }, kind: "number", min: -3, max: 3, step: 0.5, default: 0 },
    { name: "x0", label: { en: "Point x₀", ar: "النقطة x₀" }, kind: "number", min: -2, max: 2, step: 0.25, default: 1 },
    { name: "h", label: { en: "Starting h", ar: "قيمة h الابتدائية" }, kind: "number", min: 0.1, max: 2, step: 0.1, default: 1 },
  ],
  run(raw: LabParams) {
    const p = normalizeParams(functionDerivativeLab.params, raw);
    const { f, d } = rule(p.family as Family, p.a as number, p.b as number, p.c as number);
    const x0 = p.x0 as number, y0 = bounded(f(x0)), slope = bounded(d(x0));
    const curve = sample(-3, 3, 61, f);
    const tangent = sample(x0 - 1.5, x0 + 1.5, 2, x => y0 + slope * (x - x0));
    // One frame per halving of h: the secant line through (x0, f(x0)) and (x0 + h, f(x0 + h)).
    return [0, 1, 2, 3, 4].map(k => {
      const h = (p.h as number) / 2 ** k;
      const secantSlope = bounded((f(x0 + h) - y0) / h);
      return {
        series: [
          { id: "f", label: { en: "f(x)", ar: "f(x)" }, points: curve },
          { id: "tangent", label: { en: "Tangent at x₀", ar: "المماس عند x₀" }, points: tangent },
          { id: "secant", label: { en: "Secant", ar: "القاطع" }, points: sample(x0 - 1, x0 + h + 1, 2, x => y0 + secantSlope * (x - x0)) },
        ],
        markers: [
          { label: { en: "(x₀, f(x₀))", ar: "(x₀, f(x₀))" }, point: [x0, round(y0, 6)] },
          { label: { en: "(x₀ + h, f(x₀ + h))", ar: "(x₀ + h, f(x₀ + h))" }, point: [round(x0 + h, 6), round(bounded(f(x0 + h)), 6)] },
        ],
        readings: [
          { label: { en: "h", ar: "h" }, value: round(h) },
          { label: { en: "Secant slope", ar: "ميل القاطع" }, value: round(secantSlope) },
          { label: { en: "Derivative f′(x₀)", ar: "المشتقة f′(x₀)" }, value: round(slope) },
        ],
      };
    });
  },
  describe(frame, index, locale) {
    const [h, secant, derivative] = frame.readings.map(reading => format(reading.value, locale));
    const [x0, y0] = frame.markers[0].point.map(value => format(value, locale));
    return locale === "ar"
      ? `الإطار ${index + 1}: عند x₀ = ${x0} تكون f(x₀) = ${y0}. مع h = ${h} يكون ميل القاطع ${secant}، والمشتقة ${derivative}.`
      : `Frame ${index + 1}: at x₀ = ${x0}, f(x₀) = ${y0}. With h = ${h} the secant slope is ${secant}; the derivative is ${derivative}.`;
  },
};
