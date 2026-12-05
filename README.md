# Notch: Adaptive Bilingual Learning Platform

A Django API, an engine that runs the AI work, and the Notch web app (English and Arabic).

## Run it on your computer

You need **Git** and **Docker Desktop** (running). Nothing else has to be installed.

### 1. Get the code

```bash
git clone https://github.com/Lioomr/adaptive-learning-platform.git
cd adaptive-learning-platform
```

### 2. Create your `.env`

```bash
cp .env.example .env
```

Open `.env` and set:

| Setting | What to put |
|---|---|
| `DJANGO_SECRET_KEY` | any long random text |
| `POSTGRES_PASSWORD` | any password for your local database |
| `NOTCH_ENGINE_DB_PASSWORD` | another password, letters and numbers only |
| `GEMINI_API_KEY` | your own key from Google AI Studio (needed to build graphs, write questions and use the tutor) |

Keep `POSTGRES_DB=notch_demo`. Never commit `.env`.

### 3. Set up the database (first time only)

Run these in order. In the third command, replace `ENGINE_PASSWORD` with the value of `NOTCH_ENGINE_DB_PASSWORD`.

```bash
docker compose up -d --wait db
docker compose cp db/sql/engine-role.sql db:/tmp/engine-role.sql
docker compose exec -e NOTCH_ENGINE_DB_PASSWORD=ENGINE_PASSWORD db sh -c "psql -v ON_ERROR_STOP=1 -U adaptive_user -d postgres -f /tmp/engine-role.sql"
docker compose build app backend engine frontend
docker compose run --rm app python manage.py migrate
docker compose run --rm app python manage.py import_reference_course CET351
docker compose run --rm -e DJANGO_DEBUG=True app python manage.py seed_demo
docker compose run --rm -e DJANGO_DEBUG=True app python manage.py seed_demo_roadmap --sample-records
```

If you changed `POSTGRES_USER`, use it instead of `adaptive_user`. The `seed_demo` command asks for a password for the demo logins (use at least 12 characters).

The last command publishes the official SUT Data Science and AI curriculum and assigns it to the demo student, so **Roadmap** in the student portal has content. `--sample-records` marks Levels 1-2 as completed for the demo student; these are labelled sample records for local use only. Leave the flag out to start with no completions.

### 4. Start the app

```bash
docker compose up -d --build
```

Open http://localhost:3000 and sign in with the password you chose:

| Login | Role |
|---|---|
| `instructor@notch.test` | instructor |
| `student@notch.test` | student |
| `advisor@notch.test` | academic advisor |

## Admin Portal

The Admin Portal at `/admin` manages students, instructors, advisors, faculties, majors, courses, enrollments, academic terms, curricula, reports, administrators and settings. Every list and form reads and writes the live database; there is no demo data in it.

Create the first administrator once (you are asked for the password; or set `NOTCH_ADMIN_PASSWORD` for the command only):

```bash
docker compose exec backend python manage.py create_admin --email admin@notch.test --name "Notch Admin"
```

Options: `--name-ar`, `--group` (`Super Admin` by default, or `Academic Admin`, `User Management Admin`), `--superuser`. Sign in at `/login`; administrators are sent to `/admin`. Further administrators are added from **Roles & Permissions**. Endpoints and permissions: [docs/backend/admin-portal.md](docs/backend/admin-portal.md).

## Everyday use

| Task | Command |
|---|---|
| Start | `docker compose up -d` |
| Stop | `docker compose down` |
| After pulling new code | `docker compose up -d --build`, then `docker compose run --rm app python manage.py migrate` (and, once, `docker compose run --rm -e DJANGO_DEBUG=True app python manage.py seed_demo_roadmap --sample-records` for the demo roadmap) |
| Logs | `docker compose logs backend engine --since 10m` |

**Do not add `-v` to `docker compose down`.** It deletes your database.

## First walk-through

1. As the instructor, open **Semester Preparation** and add a lecture PDF under *Lectures* and a reference file under *References*. Limits: 3.5 MB and 100 pages; lectures must be PDF.
2. Start concept extraction. Without a reference file the graph has no links between concepts.
3. Open the **Question Bank** and generate questions for a few concepts.
4. As the student, open the course and practise.
5. As the student, open **Roadmap** to explore the curriculum. CET351 is the enrolled course; once its knowledge graph is published, **Explore Knowledge Map** opens its lectures, concepts and sub-concepts.

Steps 2 and 3 use your Gemini quota and are limited by `STAFF_DAILY_TOKEN_BUDGET`.

## Problems

| Symptom | Likely cause |
|---|---|
| Port 3000 or 5440 already in use | stop the other program, or change `POSTGRES_PORT` for 5440 |
| The engine keeps restarting | the engine role step was skipped, or its password differs from `.env` |
| "password authentication failed" after editing `.env` | the database keeps the password it was first created with |
| Graph build or questions fail | missing or exhausted `GEMINI_API_KEY`, or the daily token budget |

## Tests

```bash
docker compose run --rm app python -m pytest -q
```

In `Notch-Demo/frontend`: `npm ci`, then `npm run typecheck` and `npm test`. One older knowledge-graph label test is known to fail.

## Project layout

| Folder | Contents |
|---|---|
| `apps/`, `config/` | Django API |
| `engine/` | worker that runs the AI jobs |
| `Notch-Demo/frontend/` | web app |
| `reference/tilwa/` | read-only copy of Youssef Elshazly's project, which the engine runs |
| `docs/backend/` | reference notes; if they differ from the code, the code is right |

Agents working in this repository follow [`AGENTS.md`](AGENTS.md).

## Simulated demo (no backend)

The original clickable demo still works without Docker: in `Notch-Demo/frontend` run `npm ci` and `npm run dev`. See the [demo guide](Notch-Demo/README.md), [screen map](Notch-Demo/SCREEN-MAP.md) and [collaboration rules](Notch-Demo/RULES.md).

## Not ready for production

This is a local development setup. Do not put real student data in it, and do not commit secrets.
