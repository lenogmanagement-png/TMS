# Dependency security remediation

The dependency audit on 2026-12-01 found **42 vulnerabilities** (15 high, 22
moderate, 5 low) before remediation and **zero** afterward.

| Affected dependency | Remediation |
| --- | --- |
| body-parser | 2.4.0 through Express 5.3.0 |
| nodemailer | 10.6.2 |
| xlsx | Removed; both frontends now export through the existing ExcelJS-based shared library |
| vite | 7.3.8 on the existing Vite 7 release line |
| source-map-js | 1.3.0 |
| brace-expansion 5 | Removed with updated tooling; remaining older release lines updated to patched versions |
| markdown-it | Removed with updated Orval |
| zod | 4.6.7; form resolvers and code generation configuration updated for Zod 4 |
| uuid 8 and 9 | Removed; ExcelJS uses the CommonJS-compatible patched 11.1.1 |
| qs | 6.17.1 |
| minimatch 10 | Removed with updated tooling |
| fast-uri | 3.1.9 |
| postcss-selector-parser | 6.1.5, scoped override for Typography's exact vulnerable pin |
| fast-xml-parser | 5.12.1 |

The one-day package release-age protection remains enabled. Overrides are limited
to parents with no newer safe release (ExcelJS and Typography); no audit
suppressions or package firewall exceptions were added.

## Regression checks

- `pnpm --filter @workspace/api-server run test:dependencies` covers real
  spreadsheet serialization, formula-like text as literal strings, patched UUID
  bounds checks, email composition without sending, the Cloud Storage client API,
  and compressed HTTP request handling.
- `pnpm --filter @workspace/api-server run test:task-bulk` covers the existing
  Excel/CSV import pipeline against an isolated database schema.
- `pnpm --filter @workspace/api-server run test:lenog-integration` checks the
  integration authentication and request flows without external services.
- Browser checks in `playwright.task-bulk.config.ts` and
  `playwright.action-plan.config.ts` cover both frontend variants, including
  actual spreadsheet downloads and form submission.
- Both frontend production builds pass; all four managed services start.
- The upgraded generator successfully processes both output targets in
  `codegen --outdated` comparison mode. It reports expected output differences
  after the generator upgrade; existing generated clients were not rewritten.
  React Query 5 and Zod 4 are explicitly selected for future generation.

`pnpm run typecheck` still fails on existing application errors. An isolated copy
of the unchanged baseline with its original lockfile was checked for comparison:
the API had 29 errors before and 28 after, and each task frontend had 36 before
and after. Comparison by source file and TypeScript error code found no new
errors. The shared libraries and component preview app pass typechecking.
