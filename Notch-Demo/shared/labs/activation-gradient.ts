import { bounded, format, normalizeParams, round, sample, type Lab, type LabParams } from "./index";

/** Neural Networks: one neuron y = g(w·x) trained by gradient steps on the loss ½(y − target)². */
type Activation = "sigmoid" | "tanh" | "relu" | "leaky_relu";
function activation(kind: Activation) {
  switch (kind) {
    case "tanh": return { g: Math.tanh, dg: (z: number) => 1 - Math.tanh(z) ** 2 };
    case "relu": return { g: (z: number) => Math.max(0, z), dg: (z: number) => z > 0 ? 1 : 0 };
    case "leaky_relu": return { g: (z: number) => z > 0 ? z : 0.1 * z, dg: (z: number) => z > 0 ? 1 : 0.1 };
    default: {
      const s = (z: number) => 1 / (1 + Math.exp(-z));
      return { g: s, dg: (z: number) => s(z) * (1 - s(z)) };
    }
  }
}

export const activationGradientLab: Lab = {
  id: "activation-gradient",
  title: { en: "Activation function and gradient-step lab", ar: "مختبر دالة التنشيط وخطوة التدرّج" },
  summary: {
    en: "Pick an activation and a learning rate, then watch each gradient step move the weight and the loss.",
    ar: "اختر دالة تنشيط ومعدل تعلّم، ثم تابع كيف تحرّك كل خطوة تدرّج الوزن والخسارة.",
  },
  params: [
    { name: "activation", label: { en: "Activation", ar: "دالة التنشيط" }, kind: "choice", default: "sigmoid", options: [
      { value: "sigmoid", label: { en: "Sigmoid", ar: "سيغمويد" } },
      { value: "tanh", label: { en: "tanh", ar: "tanh" } },
      { value: "relu", label: { en: "ReLU", ar: "ReLU" } },
      { value: "leaky_relu", label: { en: "Leaky ReLU (0.1)", ar: "ReLU المتسربة (0.1)" } },
    ] },
    { name: "w0", label: { en: "Starting weight w", ar: "الوزن الابتدائي w" }, kind: "number", min: -3, max: 3, step: 0.25, default: -1 },
    { name: "x", label: { en: "Input x", ar: "المدخل x" }, kind: "number", min: -2, max: 2, step: 0.25, default: 1 },
    { name: "target", label: { en: "Target output", ar: "المخرج المستهدف" }, kind: "number", min: -1, max: 1, step: 0.1, default: 0.8 },
    { name: "rate", label: { en: "Learning rate η", ar: "معدل التعلّم η" }, kind: "number", min: 0.1, max: 5, step: 0.1, default: 1 },
    { name: "steps", label: { en: "Gradient steps", ar: "خطوات التدرّج" }, kind: "number", min: 1, max: 10, step: 1, default: 6 },
  ],
  run(raw: LabParams) {
    const p = normalizeParams(activationGradientLab.params, raw);
    const { g, dg } = activation(p.activation as Activation);
    const x = p.x as number, target = p.target as number, rate = p.rate as number;
    const curve = sample(-4, 4, 81, g);
    const slope = sample(-4, 4, 81, dg);
    const frames = [];
    let w = p.w0 as number;
    const path: [number, number][] = [];
    for (let step = 0; step <= (p.steps as number); step++) {
      const z = w * x, y = g(z);
      const loss = 0.5 * (y - target) ** 2;
      const gradient = bounded((y - target) * dg(z) * x);
      path.push([step, round(loss, 6)]);
      frames.push({
        series: [
          { id: "activation", label: { en: "g(z)", ar: "g(z)" }, points: curve },
          { id: "derivative", label: { en: "g′(z)", ar: "g′(z)" }, points: slope },
          { id: "loss", label: { en: "Loss by step", ar: "الخسارة لكل خطوة" }, points: path.length > 1 ? [...path] : [[0, path[0][1]], [0, path[0][1]]] as [number, number][] },
        ],
        markers: [{ label: { en: "Current z = w·x", ar: "قيمة z = w·x الحالية" }, point: [round(bounded(z), 6), round(bounded(y), 6)] as [number, number] }],
        readings: [
          { label: { en: "Step", ar: "الخطوة" }, value: step },
          { label: { en: "Weight w", ar: "الوزن w" }, value: round(bounded(w)) },
          { label: { en: "Output y", ar: "المخرج y" }, value: round(bounded(y)) },
          { label: { en: "Loss", ar: "الخسارة" }, value: round(bounded(loss)) },
          { label: { en: "Gradient ∂L/∂w", ar: "التدرّج ∂L/∂w" }, value: round(gradient) },
        ],
      });
      w = bounded(w - rate * gradient);
    }
    return frames;
  },
  describe(frame, _index, locale) {
    const [step, w, y, loss, gradient] = frame.readings.map(reading => format(reading.value, locale));
    return locale === "ar"
      ? `الخطوة ${step}: الوزن ${w}، المخرج ${y}، الخسارة ${loss}، التدرّج ${gradient}.`
      : `Step ${step}: weight ${w}, output ${y}, loss ${loss}, gradient ${gradient}.`;
  },
};
