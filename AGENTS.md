# AGENTS.md

## How we work
- The owner guides one agent at a time. There is no manager and there are no task files.
- Do only what the owner asks. Do not start sub-agents or extra sessions unless asked.
- If something is unclear, ask before doing it.

## Follow the demo design
- The Notch demo screens in Notch-Demo/ are the design. Put data into the existing screens.
- No new pages, screens or features unless the owner asks.

## Safety
- Never push without asking.
- Never print, commit or quote values from .env, passwords, API keys or connection strings.
- Never delete data, the database or Docker volumes (no "docker compose down -v") without asking.
- Ask before committing.
- Say before uploading test files or calling the AI model.

## Test before done
- Run the tests that cover your change and report the real results.
- Never weaken or delete a test to make it pass.
- Say what you did not verify.

## Project
- Django API in apps/ and config/, engine in engine/, frontend in Notch-Demo/frontend.
- reference/tilwa is a copy of Youssef's repository; the engine runs code from it.
- Run: docker compose up -d --build   (app at http://localhost:3000)
- Backend tests: docker compose run --rm app python -m pytest -q
- Frontend, in Notch-Demo/frontend: npm run typecheck and npm test
- docs/backend/ is reference material, not rules. If it differs from the code, the code is current.
