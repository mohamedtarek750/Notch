export const learningConcepts: { id: string; mastery: number; dependsOn: string[] }[] = [
  { id: "vectors", mastery: 92, dependsOn: [] as string[] },
  { id: "matrices", mastery: 76, dependsOn: ["vectors"] },
  { id: "transformations", mastery: 58, dependsOn: ["vectors", "matrices"] },
  { id: "neural-networks", mastery: 34, dependsOn: ["transformations"] },
  { id: "backpropagation", mastery: 22, dependsOn: ["neural-networks"] },
] as const;

export const conceptNames = {
  en: ["Vectors", "Matrices", "Linear transformations", "Neural networks", "Backpropagation"],
  ar: ["المتجهات", "المصفوفات", "التحويلات الخطية", "الشبكات العصبية", "الانتشار العكسي"],
} as const;

export const diagnosticQuestions = [
  {
    concept: "transformations",
    prompt: {
      en: "If a transformation maps every vector to twice its length, what is its scale factor?",
      ar: "إذا ضاعف تحويلٌ طول كل متجه، فما معامل القياس؟",
    },
    choices: { en: ["0.5", "1", "2"], ar: ["٠٫٥", "١", "٢"] },
    correctIndex: 2,
    explanation: {
      en: "A scale factor of 2 doubles each vector. That means you are ready to build on transformations.",
      ar: "معامل القياس ٢ يضاعف طول كل متجه. يمكنك الآن البناء على مفهوم التحويلات.",
    },
  },
  {
    concept: "neural-networks",
    prompt: {
      en: "Which operation combines an input vector with a layer's weights?",
      ar: "ما العملية التي تجمع متجه الإدخال مع أوزان الطبقة؟",
    },
    choices: { en: ["Matrix multiplication", "Sorting", "Subtraction only"], ar: ["ضرب المصفوفات", "الترتيب", "الطرح فقط"] },
    correctIndex: 0,
    explanation: {
      en: "A layer commonly multiplies its weight matrix by an input vector. Review matrices and transformations if that step feels unfamiliar.",
      ar: "تضرب الطبقة عادةً مصفوفة الأوزان في متجه الإدخال. راجع المصفوفات والتحويلات إذا كانت الخطوة غير واضحة.",
    },
  },
] as const;

export const tutorExamples = [
  {
    questionAr: "ممكن تشرحلي يعني إيه معامل القياس في التحويل الخطي؟",
    answerAr: "معامل القياس هو الرقم اللي بيحدد طول المتجه بعد التحويل. لو المعامل ٢، طول المتجه بيتضاعف.",
    answerEn: "A scale factor tells you how the transformation changes a vector’s length. A factor of 2 doubles it.",
  },
] as const;

export const tutorEvidence = {
  label: "Illustrative course excerpt",
  title: "Linear Algebra · Transformations",
  page: 12,
  excerpt: "A scale transformation multiplies every vector by a constant factor. A factor greater than one stretches the vector.",
  excerptAr: "يضرب تحويل القياس كل متجه في معامل ثابت. إذا كان المعامل أكبر من واحد، يزداد طول المتجه.",
} as const;

export const learningStages = ["diagnose", "adapt", "reflect"] as const;
export type LearningStage = (typeof learningStages)[number];
export type ExperienceTab = "diagnostic" | "path" | "graph" | "tutor" | "progress";

export const trustPrinciples = [
  { icon: "book", title: "Instructor-approved material", description: "The product is designed around course material reviewed by instructors." },
  { icon: "quote", title: "Course-grounded responses", description: "Tutor answers use course evidence and show a source when one is available." },
  { icon: "route", title: "Visible recommendations", description: "Learning suggestions connect to concepts and prerequisite relationships." },
  { icon: "shield", title: "Responsible AI", description: "Evidence gaps should be clear. Course learning decisions stay in context." },
] as const;
