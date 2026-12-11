# [Project name]

_Replace the heading above with the project's name, and this line with one sentence describing what this app does for users._

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 5000)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL` — Postgres connection string
- Optional secret: `DEV_LOGIN_CODE` — set a private, hard-to-guess code once in Replit Secrets, then restart the app. Developer sign in and `/dev-login` stay accessible in both frontends; the form submits directly to the API without an availability check. Reuse the same configured code for every sign-in, including after logout or a one-hour Super Admin session expires. The code stays valid until the secret changes; an unset secret prevents authentication. Changing or removing the secret revokes existing developer sessions after restart. The code is checked only by the API server and must never use a `VITE_` prefix.

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- API: Express 5
- DB: PostgreSQL + Drizzle ORM
- Validation: Zod (`zod/v4`), `drizzle-zod`
- API codegen: Orval (from OpenAPI spec)
- Build: esbuild (CJS bundle)

## Where things live

_Populate as you build — short repo map plus pointers to the source-of-truth file for DB schema, API contracts, theme files, etc._

## Architecture decisions

_Populate as you build — non-obvious choices a reader couldn't infer from the code (3-5 bullets)._

## Product

_Describe the high-level user-facing capabilities of this app once they exist._

- Task Management includes Workload Tracker in both frontends: Workload Dashboard, Routine work update, and Activity Calendar.
- Daily workload adds the selected weekday’s routine hours to each open assigned master list task’s total estimated hours divided by the inclusive calendar days from registration through due date. Task hours only apply within that date range, including weekends. Tasks missing estimates or a valid date range are flagged for completion in the master list. Completed, archived, and parking lot tasks are excluded from workload. Subtasks inherit a missing department or person in charge from their parent; task creators are not treated as assignees.
- The department filter defaults to the current user's subdepartment, falling back to their parent department. Parent filters include descendants. Calendar entries use live master list due dates.
- Routine jobs are stored in `routine_work`. Admins manage their own departments (including descendants and their secondary department); Super Admins and designated all-department management can manage every department. Ordinary staff have read access.
- Apply the additive SQL in `lib/db/migrations/20261013_workload_tracker.sql` and `lib/db/migrations/20261013_task_estimated_hours.sql` to an existing deployment, or use the usual Drizzle schema push. Existing task estimates remain unset until entered. Verify with `pnpm --filter @workspace/api-server run test:workload` (isolated database schema) and `pnpm --filter @workspace/task-manager run test:workload` (desktop and mobile).

- Lenog ⇄ TMS data connection: Lenog calls `GET /api/lenog-integration/v1/status` with a 60 s ES256 Bearer JWT (mounted before session auth); TMS calls Lenog with a cached `client_credentials` token (`los:integration`) from the Super Admin page's "Test TMS → Lenog" button. Reuses `SSO_ISSUER` / `SSO_CLIENT_ID` / `SSO_CLIENT_SECRET`.
- ODOS ⇄ TMS relay through Lenog (relay contract v2, data only, no UI): ODOS reads `/tasks`, `/workload`, `/attendance`, `/routine-work` under the same base (`src/routes/lenog-integration-data.ts`); relay tokens must bind `htm`/`htu`/`resource` and the caller is allowlisted by Lenog client ID in `RELAY_ALLOWLIST`. TMS pulls ODOS `contracts`, `manpower` and `manpower-personal` into `odos_*` tables (`src/lib/odos-sync.ts`), every 15 min in production (`ODOS_SYNC_INTERVAL_MINUTES`, 0 = off) or via Super Admin `POST /api/lenog-integration/odos-sync`. `odos_manpower_personal` is PDPA data: AES-256-GCM ciphertext keyed from `SSO_CLIENT_SECRET` (rotating it wipes and re-pulls), never logged, never served. `tasks.odos_contract_id` links a task to an ODOS contract/SRF. Apply `lib/db/migrations/20261023_odos_relay.sql` to an existing deployment.
- Lenog Portal "My TMS tasks" card: Lenog itself calls `GET /api/lenog-integration/v1/people/:lenogSub/open-tasks[?email=]` (`src/routes/lenog-open-tasks.ts`). Its token has no `caller` (relayed tokens always have one, so they are refused), `resource: "open-tasks"`, and `htu`/`jti` binding, so one token reads exactly one person. Matches `users.lenog_sub`, then an email not yet linked to any Lenog ID; disabled users get `linked:false`. Same open rule as the due task popup: PIC (subtasks inherit the parent's PIC), excluding done, completed and parking lot. Field allowlist only, at most 50 items plus `total`. `/api/auth/lenog/login?returnTo=/tasks/<id>` lands on that task after sign-in (task pages only). Verify with `run test:lenog-open-tasks` (isolated schema).
- Verify with `pnpm --filter @workspace/api-server run test:lenog-integration` (auth, no DB) and `run test:lenog-relay` (endpoints + sync, isolated schema).

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

_Populate as you build — sharp edges, "always run X before Y" rules._

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details

## LENOG UI standard

Both Task MS frontends use the corporate teal tokens in `src/index.css`, the application shell in `src/components/layout/AppLayout.tsx`, and shared UI rules in `src/lenog.css`. Dashboard and task detail cards reuse `src/components/lenog`. Keep changes aligned across both frontends.

Dashboard filters are local presentation state. Counts include tasks marked completed in the current period and archived completed tasks, and exclude parking lot records. The reporting year filters registration dates; the completion trend uses recorded `completedAt` dates only. PDF export opens the browser print dialog. Open Action Items reads existing meeting and parking lot tasks and retains their source workflows and statuses; it does not add verification/evidence fields or duplicate CAPA records. The existing My Tasks workspace retains its subtask actions.

Run the read-only UI browser checks with `pnpm --filter @workspace/task-manager exec playwright test --config playwright.lenog.config.ts --workers=1`. They mock API responses, exercise both frontend variants, and assert dashboard filtering produces no writes. No database migrations are required.

## Task bulk upload

Both frontends share `@workspace/task-bulk` for the seven-column task template, Excel/CSV reading, and validation. The template is `.xlsx` with a frozen first row, LENOG teal styling, 1,000 formatted input rows, live department lists, dependent sub-department dropdowns, and a separate Instructions sheet. Blank priority defaults to medium; blank statuses and due dates remain unset. Dates use DD/MM/YYYY; Excel date cells and both 1900/1904 serial systems are supported. Legacy CSV templates remain accepted, including their old instruction marker.

The importer maps by unique header names, rejects missing/duplicate/unknown headers, preserves physical row numbers, and previews all seven fields. Department storage follows the existing hierarchy: select the sub-department ID when present, otherwise the parent ID. Every invalid row blocks confirmation. `POST /api/tasks/bulk` uses the existing task authentication policy, rechecks current department configuration and the existing CreateTaskBody contract, and inserts the whole batch in a transaction. It never updates existing tasks. No database migration or permission change is needed. File limits: 10 MB and 1,000 tasks. If the network response is lost, refresh the task list before attempting another import.

Verify with `pnpm --filter @workspace/api-server run test:task-bulk` (Excel round trip through the real API and an isolated Postgres schema, rollback and existing-data checksum checks) and `pnpm --filter @workspace/task-manager run test:task-bulk` (browser download/upload/preview/confirmation, invalid files, and normal Add Task on both frontends; API responses are mocked). Microsoft Excel is unavailable in this environment, so manual Excel display/dropdown sign-off is still required. Repository typechecks have pre-existing errors; the bulk-upload changes do not resolve unrelated modules.

## New user tutorial

A Tutorial button in the header of both frontends opens guided lessons (`lib/tms-tutorial`, shared by both apps). Each lesson runs the real screens on DEMO data held only in the browser: `sandbox.ts` answers every `/api` call from fixtures and keeps a private copy of localStorage, so nothing a learner does is saved. While a lesson runs the browser carries the `tms_tutorial=1` cookie and `middlewares/tutorial.ts` refuses every API write that still arrives, except tutorial progress and sign in. The only record kept is `tutorial_progress` (one row per person per finished lesson).

Lessons live in `lib/tms-tutorial/src/lessons`, their DEMO data in `src/fixtures`. A screen change can break a lesson, so run `pnpm --filter @workspace/task-manager run test:tutorial` before publishing: it plays every lesson in both frontends, needs no database, and fails if a step cannot be passed, a write reaches the network or real browser data changes. Add a play line for every new step in `e2e/tutorial.spec.ts`. The server guard has its own test: `pnpm --filter @workspace/api-server run test:tutorial-guard`.
