# Lenog production-data migration

This package contains a read-only export of all 15 production PostgreSQL tables:
1,882 rows in total. It includes user accounts, active sessions, and password-reset
tokens as requested.

## Important

- The importer **replaces all records** in the listed destination tables.
- Back up the destination database first if it contains anything you need.
- The importer uses one transaction. If any insert fails, all changes roll back.
- Active sessions may not remain usable because cookies are tied to the old domain
  and session validity depends on the destination authentication configuration.
- Replit Secrets, OAuth connections, and account settings are not database records
  and must be recreated in the destination project.
- No App Storage paths were found in the exported records, so no object-file transfer
  is required for this export.

## Recommended path for a new, unpublished destination project

1. Upload and extract this package in the destination project.
2. Configure that project's required Replit Secrets.
3. Install dependencies:

   ```bash
   pnpm install
   ```

4. Apply the copied app's database schema:

   ```bash
   pnpm --filter @workspace/db run push
   ```

5. Confirm that the Shell's `DATABASE_URL` points to the destination development
   database, then import:

   ```bash
   node production-data/import-production-data.mjs --confirm-replace
   ```

6. Start the app and verify users, tasks, Goals, Action Plans, notifications, and
   history records.
7. Publish the destination project. Complete any schema confirmation shown in the
   Publishing flow.

## If the destination project is already published

Do not assume the Shell's `DATABASE_URL` is the production database; it normally
points to development. Obtain the destination production connection details from
that project's Database pane and store the full URL as a temporary Replit Secret
named `MIGRATION_DATABASE_URL`. Do not paste it into chat or commit it to files.

Then run:

```bash
node production-data/import-production-data.mjs --confirm-replace
```

After successful verification, delete the temporary `MIGRATION_DATABASE_URL` Secret.

## Validate the package

From the directory containing the TAR and checksum file:

```bash
sha256sum -c lenog-production-data.tar.sha256
```

Extract:

```bash
mkdir -p lenog-production-migration
tar -xf lenog-production-data.tar -C lenog-production-migration
```

Run the importer from the extracted directory, as shown above.