import type { Bilingual, HierarchyNode, KnowledgeModel, Relationship } from "./types";

/**
 * Simulated sample for the Knowledge Model view. Not real course data.
 * The hierarchy and the relationships are kept apart, with no positions,
 * so real data can be dropped in later in the same shape.
 */

type ConceptSeed = [id: string, name: Bilingual, definition: Bilingual];
type LectureSeed = [id: string, name: Bilingual, concepts: ConceptSeed[]];
type CourseSeed = [id: string, name: Bilingual, lectures: LectureSeed[]];

const MAJOR_ID = "major-dsai";

const courses: CourseSeed[] = [
  ["course-math", { en: "Mathematics for Data Science", ar: "الرياضيات لعلم البيانات" }, [
    ["lec-linear-algebra", { en: "Linear Algebra", ar: "الجبر الخطي" }, [
      ["c-vectors", { en: "Vectors", ar: "المتجهات" },
        { en: "An ordered list of numbers that represents a point or a direction in space.", ar: "قائمة مرتبة من الأعداد تمثل نقطة أو اتجاهًا في الفضاء." }],
      ["c-matrices", { en: "Matrices", ar: "المصفوفات" },
        { en: "A rectangular grid of numbers arranged in rows and columns.", ar: "شبكة مستطيلة من الأعداد مرتبة في صفوف وأعمدة." }],
      ["c-matrix-multiplication", { en: "Matrix Multiplication", ar: "ضرب المصفوفات" },
        { en: "Combining two matrices by taking dot products of rows with columns.", ar: "دمج مصفوفتين بحساب الضرب النقطي لصفوف الأولى مع أعمدة الثانية." }],
    ]],
    ["lec-probability", { en: "Probability", ar: "الاحتمالات" }, [
      ["c-random-variables", { en: "Random Variables", ar: "المتغيرات العشوائية" },
        { en: "A quantity whose value depends on the outcome of a random event.", ar: "كمية تعتمد قيمتها على نتيجة حدث عشوائي." }],
      ["c-conditional-probability", { en: "Conditional Probability", ar: "الاحتمال الشرطي" },
        { en: "The probability of an event given that another event has occurred.", ar: "احتمال وقوع حدث بشرط وقوع حدث آخر." }],
      ["c-distributions", { en: "Distributions", ar: "التوزيعات الاحتمالية" },
        { en: "A description of how likely each value of a random variable is.", ar: "وصف لمدى احتمال كل قيمة من قيم المتغير العشوائي." }],
    ]],
  ]],
  ["course-programming", { en: "Programming for Data Science", ar: "البرمجة لعلم البيانات" }, [
    ["lec-python-basics", { en: "Python Basics", ar: "أساسيات بايثون" }, [
      ["c-variables", { en: "Variables", ar: "المتغيرات" },
        { en: "Named places in a program that store values.", ar: "أسماء في البرنامج تحفظ القيم." }],
      ["c-loops", { en: "Loops", ar: "الحلقات التكرارية" },
        { en: "Statements that repeat a block of code while a condition holds.", ar: "تعليمات تكرر جزءًا من الشيفرة ما دام شرط ما متحققًا." }],
      ["c-functions", { en: "Functions", ar: "الدوال" },
        { en: "Reusable named blocks of code that take inputs and return results.", ar: "أجزاء مسماة من الشيفرة يعاد استخدامها، تأخذ مدخلات وتعيد نتائج." }],
    ]],
    ["lec-data-handling", { en: "Data Handling", ar: "التعامل مع البيانات" }, [
      ["c-data-frames", { en: "Data Frames", ar: "إطارات البيانات" },
        { en: "Tables of rows and named columns used to hold a dataset.", ar: "جداول من الصفوف والأعمدة المسماة تحفظ مجموعة بيانات." }],
      ["c-data-cleaning", { en: "Data Cleaning", ar: "تنظيف البيانات" },
        { en: "Fixing or removing wrong, missing or duplicated records.", ar: "تصحيح السجلات الخاطئة أو الناقصة أو المكررة أو حذفها." }],
      ["c-visualisation", { en: "Visualisation", ar: "التمثيل المرئي للبيانات" },
        { en: "Showing data as charts so patterns are easy to see.", ar: "عرض البيانات في رسوم بيانية لتسهيل رؤية الأنماط." }],
    ]],
  ]],
  ["course-ml", { en: "Machine Learning", ar: "تعلّم الآلة" }, [
    ["lec-ml-intro", { en: "Introduction", ar: "مقدمة" }, [
      ["c-artificial-intelligence", { en: "Artificial Intelligence", ar: "الذكاء الاصطناعي" },
        { en: "Building computer systems that perform tasks needing human-like intelligence.", ar: "بناء أنظمة حاسوبية تؤدي مهامًا تحتاج إلى ذكاء شبيه بذكاء الإنسان." }],
      ["c-machine-learning", { en: "Machine Learning", ar: "تعلّم الآلة" },
        { en: "Methods that let computers learn patterns from data instead of fixed rules.", ar: "أساليب تتيح للحاسوب تعلّم الأنماط من البيانات بدل القواعد الثابتة." }],
      ["c-training-data", { en: "Training Data", ar: "بيانات التدريب" },
        { en: "The examples a model learns from.", ar: "الأمثلة التي يتعلم منها النموذج." }],
    ]],
    ["lec-supervised", { en: "Supervised Learning", ar: "التعلّم الموجَّه" }, [
      ["c-regression", { en: "Regression", ar: "الانحدار" },
        { en: "Predicting a continuous number from input features.", ar: "التنبؤ بقيمة عددية متصلة من خصائص المدخلات." }],
      ["c-classification", { en: "Classification", ar: "التصنيف" },
        { en: "Predicting which category an input belongs to.", ar: "التنبؤ بالفئة التي ينتمي إليها المُدخل." }],
      ["c-model-evaluation", { en: "Model Evaluation", ar: "تقييم النموذج" },
        { en: "Measuring how well a model performs on data it has not seen.", ar: "قياس جودة أداء النموذج على بيانات لم يرها من قبل." }],
    ]],
    ["lec-neural-networks", { en: "Neural Networks", ar: "الشبكات العصبية" }, [
      ["c-perceptron", { en: "Perceptron", ar: "البيرسبترون" },
        { en: "The simplest neural unit: a weighted sum of inputs passed through a threshold.", ar: "أبسط وحدة عصبية: مجموع موزون للمدخلات يمر عبر عتبة." }],
      ["c-gradient-descent", { en: "Gradient Descent", ar: "الانحدار التدريجي" },
        { en: "Repeatedly adjusting parameters in the direction that lowers the error.", ar: "تعديل المعاملات مرارًا في الاتجاه الذي يقلل الخطأ." }],
      ["c-backpropagation", { en: "Backpropagation", ar: "الانتشار العكسي" },
        { en: "Computing each weight's share of the error by passing it backwards through the network.", ar: "حساب نصيب كل وزن من الخطأ بتمريره عكسيًا عبر الشبكة." }],
    ]],
  ]],
];

const nodes: HierarchyNode[] = [
  { id: MAJOR_ID, level: "major", parentId: null, name: { en: "Data Science and AI", ar: "علم البيانات والذكاء الاصطناعي" } },
];
courses.forEach(([courseId, courseName, lectures], ci) => {
  nodes.push({ id: courseId, level: "course", parentId: MAJOR_ID, name: courseName, order: ci + 1 });
  lectures.forEach(([lectureId, lectureName, concepts], li) => {
    nodes.push({ id: lectureId, level: "lecture", parentId: courseId, name: lectureName, order: li + 1 });
    concepts.forEach(([conceptId, conceptName, definition], k) => {
      nodes.push({ id: conceptId, level: "concept", parentId: lectureId, name: conceptName, definition, order: k + 1 });
    });
  });
});

const prerequisites: [from: string, to: string][] = [
  // Inside one lecture
  ["c-vectors", "c-matrices"],
  ["c-matrices", "c-matrix-multiplication"],
  ["c-random-variables", "c-conditional-probability"],
  ["c-random-variables", "c-distributions"],
  ["c-variables", "c-loops"],
  ["c-variables", "c-functions"],
  ["c-data-frames", "c-data-cleaning"],
  ["c-data-frames", "c-visualisation"],
  ["c-artificial-intelligence", "c-machine-learning"],
  ["c-machine-learning", "c-training-data"],
  ["c-regression", "c-model-evaluation"],
  ["c-classification", "c-model-evaluation"],
  ["c-perceptron", "c-backpropagation"],
  ["c-gradient-descent", "c-backpropagation"],
  // Across lectures in the same course
  ["c-loops", "c-data-frames"],
  ["c-functions", "c-data-cleaning"],
  ["c-machine-learning", "c-regression"],
  ["c-training-data", "c-classification"],
  ["c-regression", "c-gradient-descent"],
  // Across courses
  ["c-matrix-multiplication", "c-perceptron"],
  ["c-conditional-probability", "c-classification"],
  ["c-data-cleaning", "c-training-data"],
  ["c-distributions", "c-model-evaluation"],
];

const related: [a: string, b: string][] = [
  ["c-regression", "c-classification"],
  ["c-conditional-probability", "c-distributions"],
  ["c-data-frames", "c-matrices"],
  ["c-visualisation", "c-model-evaluation"],
];

const relationships: Relationship[] = [
  ...prerequisites.map(([from, to]) => ({ id: `pre:${from}>${to}`, type: "prerequisite", from, to })),
  ...related.map(([from, to]) => ({ id: `rel:${from}~${to}`, type: "related", from, to })),
];

export const SAMPLE_MODEL: KnowledgeModel = { nodes, relationships };
export const SAMPLE_MAJOR_ID = MAJOR_ID;
