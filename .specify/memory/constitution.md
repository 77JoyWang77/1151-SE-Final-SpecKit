# Vibe Coding 課堂搶答系統 Constitution

## Core Principles

### I. Diagram First Development (NON-NEGOTIABLE)
Diagrams are the blueprint; code MUST follow them.

- **Specification Phase**: `speckit.specify` MUST generate PlantUML Component, Class and Sequence
  diagrams. The `.puml` files MUST be stored in `./diagrams/`.
- **Artifact Generation**: After the `.puml` files are created, they MUST be converted to PNG with
  `java -jar plantuml.jar "./diagrams/*.puml"`. Output images MUST be stored in the same directory.
- **Planning Phase**: `speckit.plan` MUST use these diagrams as the primary blueprint for the
  application architecture and components.
- **Implementation Phase**: After `speckit.implement` generates code, a verification step MUST
  confirm the final code is fully consistent with the diagrams. Any divergence MUST be fixed by
  updating the diagram (via PR) or the code before merge.

Rationale: Diagrams give the AI explicit constraints and give humans a visual basis for checking
AI output; they are also a graded artifact.

### II. GitHub Collaboration (NON-NEGOTIABLE)
- Direct pushes to `main` are forbidden. Every change MUST go through a feature branch and a
  Pull Request.
- A PR MUST be reviewed by the team's designated reviewer, and the review MUST be recorded on the
  PR (as a review or a comment), before merging. The review MAY be performed with an AI review
  tool, but its findings MUST be confirmed by a human. Blocking findings MUST be resolved before
  merge, and the author MUST NOT merge a PR that has not been reviewed.
- The PR author MAY act as the designated reviewer (including when the reviewer and author share
  the same GitHub account and a formal approval is therefore impossible), provided that the
  review is performed with an AI review tool, its findings are posted on the PR, and the author
  confirms them as a human before merging.
- Branch names MUST be descriptive (e.g. `feat/<sub-feature>`, `fix/<topic>`, `docs/<topic>`).
- Commit messages MUST follow Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `test:`).
- Work items SHOULD be tracked as GitHub Issues and linked from the PR that resolves them.
- Each PR MUST be small and focused on a single sub-feature or document change.

Rationale: Collaboration through GitHub features is a graded item and keeps work auditable.

### III. Sub-Feature Decomposition
The specification MUST split the system into independent sub-features (e.g. Guided Notes
import, session phase control, buzz-in, results viewing, export). Each sub-feature MUST have its
own user stories and acceptance criteria, and MUST map to its own branch and PR(s).

Rationale: Independent slices allow parallel work among members and incremental verification.

### IV. Dynamic Guided Notes Import/Export (NON-NEGOTIABLE)
- Import and export MUST NOT rely on static positions (e.g. "answer 1 always goes to cell C19").
- The system MUST dynamically parse the supplied Guided Notes to locate questions and blanks, and
  MUST write the winning answers into the original blanks of that same Guided Notes.
- Only question numbers are imported; question text is not required. The question count MUST
  match the Guided Notes.
- The implementation MUST be verified against more than one differently-structured Guided Notes:
  the single-question template and at least one differently-structured single-question variant.
- The question-group layout is a course bonus feature (`docs/requirements.md`) and is currently out
  of scope. Import MUST reject it with an explicit "unsupported" message, MUST NOT create or change
  a session, and MUST perform zero writes to that Guided Notes. This rejection MUST be verified
  against the question-group template. If question-group support is added later, it MUST be
  verified like the single-question layouts.

Rationale: TAs test with a different Guided Notes; a static mapping fails the core requirement.

### V. Fair and Secure Buzz-In Semantics (NON-NEGOTIABLE)
- The order of buzz-in submissions MUST be decided by a server-side timestamp or sequence, never
  by client-provided time.
- Before the buzz-in session ends, a student MUST NOT be able to see other groups' answers or
  progress; this MUST be enforced on the server, not only hidden in the UI.
- The activity phase (before start / in progress / ended) MUST be synchronized across all users.
- Answers are submitted per group; the fastest group's answer for a question is the winning one.
- Role boundaries MUST be enforced server-side: only teachers can open/close buzz-in, view all
  results during the session, and export.

Rationale: These are the core behavioral guarantees of the product and must hold under test.

### VI. Security and Secrets Hygiene
Passwords, API keys, tokens and any sensitive data MUST NOT appear in code, documents, commit
history, or AI conversation logs submitted. Secrets MUST be supplied via untracked local
configuration (e.g. `.env`), and `.gitignore` MUST exclude such files from the first commit.

Rationale: Leaking secrets is explicitly prohibited by the course rules.

### VII. Local-First Simplicity
The system MUST run on a single local machine and MUST simulate multiple users locally (e.g.
multiple browser windows). Exposing a server to other devices is not required. Choose the
simplest design that satisfies the requirements; added complexity MUST be justified in the plan.
The technology stack is NOT fixed by this constitution and MUST be chosen and justified in
`speckit.plan`.

Rationale: Reduces setup cost and risk within a tight deadline.

### VIII. Verified AI-Assisted Development
- All code MUST be produced through the AI-agent workflow (Spec Kit commands); this repository
  MUST follow the Spec Kit flow: constitution → specify → plan → tasks → implement.
- AI-generated documents and code MUST be checked by a human against the requirements, in
  addition to automated tests.
- Automated tests MUST cover the core behaviors in Principles IV and V; a feature is not done
  until its tests pass and a human has manually verified it.
- AI conversation logs MUST be preserved for submission.
- AI usage MUST be monitored; start with cost-efficient models and escalate to the most capable
  model only when needed.

Rationale: The grade depends on correctness, document/code/demo consistency, and AI-usage
awareness.

## Additional Constraints

- **Consistency with OpenSpec team**: The SpecKit and OpenSpec sub-teams MUST deliver the same
  system functionality. Any change to the shared feature scope MUST be discussed with the other
  sub-team before being adopted, and the outcome recorded in the relevant spec.
- **Required features**: Teacher and student roles; Guided Notes import; start/end buzz-in;
  teacher views status and results; export winning answers into the original Guided Notes;
  per-group answer submission; students view results after buzz-in ends. Extra features are
  optional and MUST NOT compromise required ones.
- **Deliverables**: Documents (constitution, spec, plan, tasks, diagrams), code, and a demo video
  (≤ 5 minutes, YouTube) MUST be mutually consistent.
- **Deadline**: Submission is due 2026-11-30 00:00; late penalties apply thereafter.

## Development Workflow

1. Amend the constitution (if needed) via PR.
2. `/speckit-specify` → spec with sub-features and PlantUML diagrams (PNG generated).
3. `/speckit-clarify` as needed, then `/speckit-plan` using the diagrams as blueprint.
4. `/speckit-tasks` → tasks grouped by sub-feature; `/speckit-analyze` for consistency.
5. `/speckit-implement` on feature branches; open a PR per sub-feature; review; merge.
6. Verify code against diagrams, run tests, perform manual verification, then record the demo.

Quality gates for every PR: passes tests, diagrams consistent with code, no secrets, and a
review recorded on the PR per Principle II.

## Governance

This constitution supersedes other practices for this project. Amendments MUST be proposed via
PR, reviewed per Principle II, and documented with a version bump. Versioning follows
semantic versioning: MAJOR for incompatible principle removals or redefinitions, MINOR for new
principles or materially expanded guidance, PATCH for clarifications. All PRs and reviews MUST
verify compliance with this constitution; deviations MUST be justified in writing in the PR.

**Version**: 2.0.0 | **Ratified**: 2026-11-20 | **Last Amended**: 2026-11-21
