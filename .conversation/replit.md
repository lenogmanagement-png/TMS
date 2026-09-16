# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **Auth**: Replit Auth (OpenID Connect with PKCE) — supports Google login
- **Frontend**: React + Vite + TailwindCSS + shadcn/ui + React Query

## Structure

```text
artifacts-monorepo/
├── artifacts/              # Deployable applications
│   ├── api-server/         # Express API server
│   └── task-manager/       # React + Vite frontend (task management app)
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   ├── db/                 # Drizzle ORM schema + DB connection
│   └── replit-auth-web/    # Browser auth hook (useAuth)
├── scripts/                # Utility scripts (single workspace package)
│   └── src/                # Individual .ts scripts
├── pnpm-workspace.yaml     # pnpm workspace
├── tsconfig.base.json      # Shared TS options
├── tsconfig.json           # Root TS project references
└── package.json            # Root package with hoisted devDeps
```

## App: Taskly (Task Manager)

A personal task management app with Google login via Replit Auth.

### Features
- Landing page with Google sign-in
- Protected dashboard with task stats
- Full task CRUD (create, read, update, delete)
- Task filtering by status/priority
- Task details page

### Task Data Model
- `id`, `userId`, `title`, `description`, `status` (todo/in_progress/done), `priority` (low/medium/high), `dueDate`, `createdAt`, `updatedAt`

### Auth
- Uses `@workspace/replit-auth-web` for browser auth state
- `useAuth()` hook exposes `{ user, isLoading, isAuthenticated, login, logout }`
- Session stored in PostgreSQL `sessions` table
- Users stored in PostgreSQL `users` table

## Database Schema

- `sessions` — session storage for auth
- `users` — user accounts (from OIDC claims)
- `tasks` — task records per user

## API Routes

All routes mounted at `/api`:

### Auth
- `GET /api/auth/user` — current user
- `GET /api/login` — start OIDC login
- `GET /api/callback` — OIDC callback
- `GET /api/logout` — logout

### Tasks
- `GET /api/tasks` — list user's tasks
- `POST /api/tasks` — create task
- `GET /api/tasks/stats` — task statistics summary
- `GET /api/tasks/:id` — get task
- `PATCH /api/tasks/:id` — update task
- `DELETE /api/tasks/:id` — delete task

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references.

- **Always typecheck from the root** — run `pnpm run typecheck`
- **`emitDeclarationOnly`** — only `.d.ts` files during typecheck; JS bundling by esbuild/vite
- **Project references** — when package A depends on package B, A's `tsconfig.json` must list B in `references`

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Running Codegen

After OpenAPI spec changes:
```bash
pnpm --filter @workspace/api-spec run codegen
```

## DB Migrations (Dev)
```bash
pnpm --filter @workspace/db run push
```
