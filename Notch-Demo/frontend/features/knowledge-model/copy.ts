import type { Bilingual, Lang, Level } from "./types";

export const pick = (b: Bilingual, lang: Lang) => b[lang] || b.en;

/** Numbers as the rest of the app writes them (Arabic-Indic digits in Arabic). */
export const num = (n: number, lang: Lang) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-GB").format(n);

export const LEVEL_NAMES: Record<Level, Bilingual> = {
  major: { en: "Major", ar: "تخصص" },
  course: { en: "Course", ar: "مقرر" },
  lecture: { en: "Lecture", ar: "محاضرة" },
  concept: { en: "Concept", ar: "مفهوم" },
};

export const LEVEL_PLURALS: Record<Level, Bilingual> = {
  major: { en: "Majors", ar: "التخصصات" },
  course: { en: "Courses", ar: "المقررات" },
  lecture: { en: "Lectures", ar: "المحاضرات" },
  concept: { en: "Concepts", ar: "المفاهيم" },
};

export const COPY = {
  title: { en: "Knowledge Model", ar: "نموذج المعرفة" },
  simulated: { en: "Simulated", ar: "محاكاة" },
  simulatedNote: { en: "Sample data for illustration. Not your course data.", ar: "بيانات نموذجية للتوضيح وليست بيانات مقررك." },
  levels: { en: "Knowledge levels", ar: "مستويات المعرفة" },
  breadcrumb: { en: "Breadcrumb", ar: "مسار التنقل" },
  legend: { en: "Legend", ar: "دليل الرموز" },
  reference: { en: "Reference", ar: "مرجع" },
  graph: { en: "Knowledge model graph", ar: "مخطط نموذج المعرفة" },
  links: { en: "links", ar: "روابط" },
  details: { en: "Details", ar: "التفاصيل" },
  closeDetails: { en: "Clear selection", ar: "إلغاء التحديد" },
  zoomIn: { en: "Zoom in", ar: "تكبير" },
  zoomOut: { en: "Zoom out", ar: "تصغير" },
  fit: { en: "Fit to view", ar: "ملاءمة العرض" },
  back: { en: "Back to parent", ar: "رجوع إلى المستوى الأعلى" },
  expand: { en: "Expand", ar: "توسيع" },
  collapse: { en: "Collapse", ar: "طي" },
  courses: { en: "Courses", ar: "المقررات" },
  lectures: { en: "Lectures", ar: "المحاضرات" },
  concepts: { en: "Concepts", ar: "المفاهيم" },
  crossCourse: { en: "Cross-course links", ar: "روابط مع مقررات أخرى" },
  references: { en: "References", ar: "المراجع الخارجية" },
  relatedLectures: { en: "Related lectures", ar: "محاضرات مرتبطة" },
  englishName: { en: "English name", ar: "الاسم بالإنجليزية" },
  arabicName: { en: "Arabic name", ar: "الاسم بالعربية" },
  definition: { en: "Definition", ar: "التعريف" },
  ownConcept: { en: "Own concept: it belongs to this lecture.", ar: "مفهوم أصيل: ينتمي إلى هذه المحاضرة." },
  referenceNote: { en: "Reference: the same concept shown again here. It belongs to", ar: "مرجع: المفهوم نفسه معروض هنا مرة أخرى، وينتمي إلى" },
  referenceItemNote: { en: "Reference: shown again here. It belongs to", ar: "مرجع: معروض هنا مرة أخرى، وينتمي إلى" },
  goToOrigin: { en: "Go to origin", ar: "الانتقال إلى الأصل" },
  openCourses: { en: "Open courses", ar: "فتح المقررات" },
  openLectures: { en: "Open lectures", ar: "فتح المحاضرات" },
  openConcepts: { en: "Open concepts", ar: "فتح المفاهيم" },
  openConcept: { en: "Open concept view", ar: "فتح عرض المفهوم" },
  none: { en: "None", ar: "لا يوجد" },
  incoming: { en: "in", ar: "وارد" },
  outgoing: { en: "out", ar: "صادر" },
  hint: {
    en: "Click a card, or press Enter, to see its details. Double-click, or press Enter again, to open it. Esc clears the selection.",
    ar: "انقر على بطاقة أو اضغط Enter لعرض تفاصيلها، وانقر مرتين أو اضغط Enter مرة أخرى لفتحها. يلغي Esc التحديد.",
  },
  selectedNow: { en: "Selected", ar: "تم تحديد" },
  openedNow: { en: "Opened", ar: "تم فتح" },
  myCourse: { en: "My course", ar: "مقرري" },
  sample: { en: "Sample", ar: "نموذج" },
  source: { en: "Data shown", ar: "البيانات المعروضة" },
  lectureSlides: { en: "Lecture slides", ar: "شرائح المحاضرة" },
  outsideLectures: { en: "Not in a lecture", ar: "خارج المحاضرات" },
  waiting: { en: "Waiting for approval", ar: "بانتظار الاعتماد" },
  waitingNote: {
    en: "Extracted but not published yet, so not on the map. Approve them in the concept list above.",
    ar: "مُستخرجة ولم تُنشر بعد، لذا لا تظهر في الخريطة. اعتمدها من قائمة المفاهيم أعلاه.",
  },
  scoring: { en: "Being scored", ar: "قيد التقييم" },
  needsApproval: { en: "Needs approval", ar: "تحتاج إلى اعتماد" },
  awaitingPublication: { en: "Approved, publishing", ar: "معتمدة، قيد النشر" },
  loadingMap: { en: "Loading the knowledge map", ar: "جارٍ تحميل خريطة المعرفة" },
  nothingPublished: { en: "Nothing is published yet", ar: "لم يُنشر شيء بعد" },
  nothingPublishedNote: {
    en: "Run the concept extraction on your lectures. Concepts appear here once they are published.",
    ar: "شغّل استخراج المفاهيم على محاضراتك. تظهر المفاهيم هنا بعد نشرها.",
  },
  mapError: { en: "The knowledge map could not be loaded", ar: "تعذّر تحميل خريطة المعرفة" },
  retry: { en: "Retry", ar: "إعادة المحاولة" },
} satisfies Record<string, Bilingual>;
