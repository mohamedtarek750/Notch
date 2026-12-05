import { readFile } from "node:fs/promises";
import path from "node:path";
import { notFound } from "next/navigation";

export async function GET() {
  if (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_NOTCH_PERSONALIZATION_FIXTURE !== "1") notFound();
  const filename = path.join(process.cwd(), "dev", "activity-lab", "classification-outcomes-synthetic.pdf");
  const pdf = await readFile(filename);
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline; filename=classification-outcomes-synthetic.pdf", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
