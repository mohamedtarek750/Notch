import type { Metadata } from "next";
import { LandingPage } from "@/features/landing/components/landing-page";
import { isLiveMode } from "@/services/api-mode";

export const metadata: Metadata = {
  title: { absolute: "Notch — Learn at your angle" },
  description: "Discover knowledge gaps, follow a personalized learning path, and explore course-grounded support in English and Arabic.",
  openGraph: {
    title: "Notch — Learn at your angle",
    description: "Explore connected concepts, personalized learning paths, and bilingual course support.",
    type: "website",
  },
};

export default function Home() {
  return <LandingPage startRoute={isLiveMode() ? "/login" : "/demo"} />;
}
