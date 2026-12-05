import { redirect } from "next/navigation";
/** Departments and majors are managed with their faculties. */
export default function Page() {
  redirect("/admin/faculties");
}
