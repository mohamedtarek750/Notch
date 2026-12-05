# Activity Lab

Person 2’s standalone development harness uses synthetic CET351 content and learner profiles.

The [Phase 7A handover](../../../../docs/student-portal-team/notch_personalization/PHASE_7A_HANDOVER.md) collects the connected acceptance flow, team contracts, and deferred persistence proposal. In the Effectiveness Lab, choose **Connected checkpoint verification** to inspect outcomes emitted through the mock workspace checkpoint.

## Compatible fixture contract

The guided exercise uses the existing `guided_exercise` v1 registry configuration with an `exercise_ref`. The Phase 3A internal content contract gains a matching `guided_exercise` strategy backed by the existing validated text sections payload. It is a reviewed fixture strategy and is unavailable to the fixture generation adapter. Existing preference identifiers and production renderer availability stay as they are. Guided, exploratory, and challenge are activity modes scoped to the recall instance.

The development transport sends a revision reference, template version, fixture release, structured payload, and allowed modes. State and lifecycle feedback are separate from the academic revision. Snapshots contain development exploration state. Person 1 retains practice authorization, grading, and evidence collection.

## Run

Install the repository Python dependencies in `.venv` and install the locked frontend and engine dependencies with `npm ci` in their respective directories. Run from the repository root in PowerShell:

```powershell
.venv/Scripts/python.exe -m scripts.activity_lab
```

Open [the Activity Lab](http://127.0.0.1:3064/). The loopback server bundles the React entry point using the engine lockfile's existing esbuild dependency. It uses in-memory fixtures and requires no database connection or provider key. Choose a profile to see the Phase 2 plan, then select a block or another eligible fixture revision. Copy a snapshot from the inspector and paste it back to test restoration under the same profile, content revision, template, and mode. The invalid, obsolete, and revoked scenarios exercise controlled unavailable states.

To run the Chromium checks while the lab is running:

```powershell
node Notch-Demo/frontend/dev/activity-lab/browser.mjs
```

Screenshots are saved in `.venv/activity-lab-evidence/`.

## Phase 5A workspace prototype

Run `.venv/Scripts/python.exe -m scripts.activity_lab --port 3066` from the repository root. Open [the workspace](http://127.0.0.1:3066/workspace). The [Activity Lab](http://127.0.0.1:3066/) is available on the same server. Use **Development controls** to switch among six synthetic profiles or simulate academic changes and revoked access. Use **Presentation** in the middle panel for temporary choices. The prerequisite-gap profile exposes a separate mock review and authoritative mock clearance.

Run `node Notch-Demo/frontend/dev/activity-lab/workspace-browser.mjs` while that server is running. The script captures desktop, mobile, and dark-mode screenshots in `.venv/workspace-evidence/`.

### Middle-panel integration boundary

`MiddlePanel` receives a concept label, objective label and an authoritative `ExperienceView`. The view contains the objective and release, experience revision, ordered content references with template versions, active reference, completion flags, optional displayed block and activity snapshot, presentation choice and status. The parent supplies loading and error state. An unavailable view suppresses content. A completed block can be displayed in read-only review.

The parent handles typed activity, mode, presentation, review, continue, resume and regeneration events. It returns a fresh authorized view. Inject Person 1’s checkpoint component through the `checkpoint` slot. The fixture checkpoint buttons and mock remediation decisions are adapter code; a production clearance or completion must come from Person 1.

Person 3 supplies the surrounding roadmap and contextual support, authenticates the workspace, and coordinates any HTTP, shared type, or navigation changes. Server composition must derive learner and course scope, reauthorize source and release access, check renderer/template compatibility, and keep worker or source-display rights independent. Person 2 supplies the middle panel and runtime. Proposed shared additions are a versioned experience view, scoped presentation request and pending result, and an authoritative activity/experience resume reference. These require Person 1 and Person 3 review before changing any shared contract.

The synthetic repository keeps the authoritative plan, policy versions, synthetic learner and session references, activity snapshots, temporary selection and remediation return state in memory. The browser keeps an opaque handle and schema version. Reload can restore while the process and handle survive. Obsolete handles and revoked content are rejected or suppressed. Production persistence, cross-device synchronization and concurrent updates belong to later integration.
