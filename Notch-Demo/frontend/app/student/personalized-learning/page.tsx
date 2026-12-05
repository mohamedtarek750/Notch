import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PersonalizedLearningPreview } from "@/features/student/live/personalized-learning-preview";

export const metadata: Metadata = { title: "Personalized learning preview" };

export default function Page() {
  const enabled = process.env.NODE_ENV === "development"
    && process.env.NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE === "1";
  if (!enabled) notFound();
  return <PersonalizedLearningPreview />;
}
