import { execFileSync } from "node:child_process";
import path from "node:path";
import seedBrowser from "./global-setup";

export default function setupStudentTeam() {
  // Check the actual connection before the existing browser seeder can write fixtures.
  const check = [
    "from django.db import connection",
    "from django.core.management.base import CommandError",
    "with connection.cursor() as cursor:",
    "    cursor.execute(\"SELECT current_database(), shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = current_database()\")",
    "    name, marker = cursor.fetchone()",
    "    if name != connection.settings_dict['NAME'] or marker != 'notch-student-team-disposable-v1':",
    "        raise CommandError('The connected database is not marked for Student Portal team fixtures.')",
  ].join("\n");
  execFileSync(process.env.NOTCH_PYTHON ?? "python", ["manage.py", "shell", "-c", check], {
    cwd: path.resolve(__dirname, "../../../.."),
    env: { ...process.env, DJANGO_SETTINGS_MODULE: "config.settings.dev" },
    stdio: "inherit",
  });
  seedBrowser();
}
