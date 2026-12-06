# Phase 1 student onboarding database handover

## Scope and ownership

- Feature: seven-question, four-step student onboarding with resumable drafts and independent completion evidence.
- Repository: `mohamedtarek750/Notch`; local branch: `codex/student-onboarding-phase1`.
- Patch reference: uncommitted local branch changes. The owner requires approval before a commit; record the eventual commit SHA before deployment.
- Database owner: the authorized teammate. This change has **not** been applied to the hosted Neon database.

## Schema change

- Existing model and table: `apps.accounts.models.Preference`, `nb_preference`; the account relationship remains one-to-one.
- Migration: `apps/accounts/migrations/0007_preference_onboarding.py`.
- Dependency: `accounts.0006_loginfailureguard_auditevent_policy_and_more`.
- Adds `onboarding_draft` as a non-null JSON field with an empty-object default, and `onboarding_completed_at` as a nullable timestamp.
- Adds no table, identity, enrollment, academic evidence, mastery, consent, or uniqueness constraint.
- Existing preference rows receive an empty draft and null completion timestamp. No data backfill is required. Existing presentation and language values remain intact and can prefill compatible questionnaire answers at read time. Completion is never inferred from those legacy values.

## Compatibility and deployment order

The currently deployed backend can ignore the added columns after migration. The new backend reads them during `/me`, so deploy the migration **before** serving the new backend and frontend. The hosted deployment documentation says the Railway backend runs migrations on startup; the authorized teammate should confirm a successful migration before directing traffic to the new application version. Do not use a shared hosted database for local tests.

Before migration, the authorized teammate should capture and verify a restorable database backup using the team's hosted database procedure. Preserve the previous backend release for recovery. Confirm no parallel migration process is running.

## Commands for the authorized teammate only

These commands have **not** been run against the hosted database. Run them only in the approved backend environment with the teammate's existing managed credentials and backup process:

```bash
python manage.py showmigrations accounts
python manage.py migrate accounts 0007_preference_onboarding --plan
python manage.py migrate accounts 0007_preference_onboarding
python manage.py showmigrations accounts
python manage.py check
```

After migration, confirm `0007_preference_onboarding` is marked applied, an existing student's old preference fields remain unchanged, an uncompleted account has no completion timestamp, and authenticated draft save/read/complete succeeds for an authorized test student. Check that instructor and administrator onboarding requests are denied. Use only approved test accounts; do not seed or reset shared records.

## Rollback

The safest recovery is to stop the new backend and frontend, restore the verified pre-migration database backup under the team's recovery procedure, and redeploy the prior application version. A schema-only reverse command is:

```bash
python manage.py migrate accounts 0006_loginfailureguard_auditevent_policy_and_more
```

Reversing `0007` drops the draft and completion columns and permanently loses answers written after migration. Do not run that command on the hosted database without the authorized teammate's explicit recovery decision and backup. Reapply `0007` only after compatibility is confirmed.

## Local verification status

Source review confirmed that `0006` is the latest account migration in authoritative `main` and that the existing `Preference` fields match the migration dependency. Python syntax compilation passed. Django migration consistency and database tests remain pending because the current machine has no Docker installation or local Django environment; no hosted database connection was attempted.
