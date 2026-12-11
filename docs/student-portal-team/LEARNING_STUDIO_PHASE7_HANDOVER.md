# Learning Studio Phase 7: automatic personalization from counted choices

Scope: Phase 7 of `LEARNING_STUDIO_PLAN.md`, under decision D-LS1 (which resolves B1).
- Lesson defaults learn from the choices a learner makes again and again.
- The learner sees everything that was counted and controls it on the existing Settings page (`/student/st18`).
- No new page.

## What is stored (D-LS1)

`nb_preference_signal` is a new table (`accounts.PreferenceSignal`). It has one row per account, signal and value, holding:
- `count`, how many times the value was explicitly chosen;
- `last_day`, the UTC day of the last choice.

Nothing else is stored: no durations, no answers, no prompts, no times finer than a day, and no inferred learning style. A test checks the model's field list so a new field cannot be added unnoticed.

| Signal | Values | Counted when |
|---|---|---|
| `style` | analogy, step_by_step, worked_example, real_world, summary | The learner picks a style in the lesson's Personalize menu. "Default" is not a choice. |
| `detail` | brief, standard, detailed | The learner picks a level of detail in Personalize. |
| `language` | en, ar | The learner picks an explanation language in Personalize. "Same as the interface" is not counted. |
| `activity` | lab, checkpoint, understanding_check | The learner opens a lab, asks for a graded checkpoint, or opens the understanding check. Closing a lab is not counted. |

**Settings.** `nb_preference` gains two columns:
- `auto_personalization`, default on;
- `personalization_locks`, a list of style, detail and language.

Migration `accounts/0008` is additive.

**Erasure.** "Erase my data" deletes the account's signals. "Download my data" (`/me/data`) now includes `personalization`.

## How it is used

For style, detail and language, a value becomes the **learned default** when both hold:
- it was chosen at least `LEARN_AFTER = 3` times;
- it was chosen more often than any other value of that key. A tie is not a favourite.

Activities are shown but never become defaults. The rule is version `ls-counts-v1`, and the threshold is provisional.

**On the lesson page,** for each key the default is:
1. the learner's per-lesson override, if they made one;
2. otherwise the learned value;
3. otherwise their onboarding answer, as before.

The Personalize menu says when a learned value is in use.

**Turning it off** stops both recording and using. A **lock** keeps the learner's own answer for that key. **Reset** deletes all counts and keeps the settings.

## API (students only, like onboarding)

- `GET /me/personalization` returns `{automatic, locks, signals: [{signal, value, count, last_day}], learned, learn_after, policy_version}`.
- `PUT /me/personalization` takes `{automatic?, locks?}`. An empty body or an unknown key returns 400.
- `POST /me/personalization/choices` takes `{signal, value}`. It accepts only the values in the table above, and returns `{recorded: false}` and stores nothing while automatic is off.
- `POST /me/personalization/reset`.

## Files

**Backend**
- `apps/accounts/personalization.py`: the rules.
- `apps/accounts/models.py`; `migrations/0008_preference_signals.py`.
- `apps/accounts/api.py`, `serializers.py`, `urls.py`: the endpoints and the data export.
- `apps/accounts/services.py`: erasure.

**Frontend**
- `services/api-types.ts` and `services/api-client.ts`.
- `features/student/portal/learning/learning-page.tsx`: learned defaults and counting Personalize choices.
- `features/student/portal/learning/live-teacher.tsx`: counting lab and checkpoint choices.
- `features/student/live/personalization-settings.tsx`, the new card, shown on `preferences.tsx` (not on first-access onboarding).

**Tests**
- `apps/accounts/tests/test_personalization.py` (7 tests, 14 cases): what is stored, the learning rule, locks and off, reset, choice and settings validation, own-only, export and erasure.
- The account endpoint matrix lists the four new routes as students only.
- Browser:
  - "Personalization: …" in `live-session-studio.spec.ts`: learned defaults start the lesson, and only explicit choices are counted.
  - New `live-personalization.spec.ts`: counts are shown, and lock, off and reset work.

## Not verified

- Not tried on the live site.
- The threshold of 3 is provisional. Like every default in this plan, the owner can change it.
- No `preference_changed` analytics event is written. That needs the B9 privacy review and belongs to Phase 8.
- `live-course.spec.ts` already has 4 failing tests on `main` (its course page mock is out of date). They fail the same way without this change.
