# Student Portal integration architecture

Django owns learner/account/session, academic state and API authorization. PostgreSQL contains the pinned Tilwa reference layer and Django-owned tables. The restricted TypeScript worker executes leased jobs only. Next.js composes the live workspace using session cookies and CSRF. Demo routes retain their own mock state.

```mermaid
flowchart LR
  I[Instructor portal] --> A[Academic records and release gates]
  S[Student workspace / Person 3] --> D[Django session, tenant and enrollment]
  D --> A
  D --> L[Readiness, diagnosis, practice / Person 1]
  L --> E[Eligible evidence and tracer adapter]
  E --> L
  L --> P[Presentation and activity selection / Person 2]
  D --> R[Source rights / Person 3]
  A --> R
  R --> P
  P --> J[Existing job service]
  D --> J
  J --> W[Restricted TypeScript worker]
  W --> J
```

The workspace consumes released objective context, knowledge/readiness and recommendation. It composes the roadmap and academic support with Person 1 practice/diagnosis controls and Person 2 middle-panel content. Person 3 owns the layout and shared API facade. Keep existing component slots through props and typed composition. `ConceptExplanation` currently serves both middle-panel explanation and right-panel tutor; coordinate a narrow shared transport/presentation split before concurrent edits. Person 2 owns generated presentation and activity components, while Person 3 owns the interactive tutor.

For practice, Django authorizes and issues a bank revision, grades a canonical option, records at most one answer per delivery and applies eligible evidence. The worker never chooses an academic route. For tutoring, authorize at submission, before dispatch including embedding, delivery, consumption and source open as applicable. Instructor-owned graph, question, material and activity approval remain separate. Student reads do not trigger publication.
