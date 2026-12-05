# Notch Student Portal team

Build the live Student Portal around the adaptive three-panel workspace. Start from the common checkpoint shared by the initial tips of `origin/integration/student-portal` and the three feature branches. The verified code tree is merge commit `10825bfe814b5205af4018743b7b45a8f9874b05` plus the publication handover updates. It combines the prepared baseline `d8e40cc` with the fetched landing-page changes on `origin/main` at `44133e3`.

1. Read [repository instructions](../../AGENTS.md) and [the specification handover](../Notch_Student_Portal_Codex_Package/notch_student_portal/CODEX_HANDOVER.md), then the remaining specification files.
2. Read [approved amendments](APPROVED_DECISIONS.md), [architecture](TEAM_ARCHITECTURE.md), [contracts](SHARED_CONTRACTS.md), [file ownership](FILE_OWNERSHIP.md), and [database ownership](DATABASE_OWNERSHIP.md).
3. Follow [isolated setup](DEVELOPMENT_SETUP.md) and the [integration plan](INTEGRATION_PLAN.md).
4. Read your implementation spec and create a worktree or switch to the assigned feature branch.

| Workstream | Spec | Local branch |
|---|---|---|
| 1 | [Learning Intelligence](PERSON_1_LEARNING_INTELLIGENCE.md) | `feature/student-learning-intelligence` |
| 2 | [Personalized Learning and Activities](PERSON_2_PERSONALIZATION.md) | `feature/student-personalization` |
| 3 | [Student Experience, Tutor and Integration](PERSON_3_STUDENT_EXPERIENCE.md) | `feature/student-experience` |

The baseline has released-structure navigation, return to recent practice, shared grading, objective-bound tutor, account preferences and a replaceable tracing adapter that retains the operational BKT comparator. It lacks durable diagnosis and remediation, approved activity release and permission-aware student source viewing. Fixture outcomes represent desired cases. See the [earlier delivery report](../backend/student-portal-delivery.md) and [baseline verification](BASELINE_VERIFICATION.md).

Clone the project and check out only your assigned remote branch. Git creates a corresponding local tracking branch. Use a separate checkout and isolated database for each developer.

```bash
git clone https://github.com/Lioomr/adaptive-learning-platform.git
cd adaptive-learning-platform
# Person 1
git switch --track origin/feature/student-learning-intelligence
# Person 2
git switch --track origin/feature/student-personalization
# Person 3
git switch --track origin/feature/student-experience
```

In the new worktree follow the isolated setup instructions. Person 1 is **READY WITH DOCUMENTED DEPENDENCIES** on the outcome policy. Person 2 is **READY WITH DOCUMENTED DEPENDENCIES** on the authorized first simulation and source/activity release contracts. Person 3 is **READY WITH DOCUMENTED DEPENDENCIES** on read-time source permissions and the other two workstreams' live feature components.

Every developer can begin with the shared fixture. Confirm institutional diagnosis rules, approved first live simulation sources, and document display policy before enabling those features. Production remains on hold pending release verification and owner authorization.
