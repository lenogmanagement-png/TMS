---
name: Production data imports
description: Safety requirements for importing Lenog database export packages.
---

Treat exported rows as unordered: parent records must be inserted before self-referencing children, and JSON/JSONB values must be explicitly serialized for the PostgreSQL driver.

**Why:** The production export was complete, but naive file-order inserts repeatedly triggered foreign-key and JSON parsing failures. The transaction rollback prevented partial replacement.

**How to apply:** Keep replacement imports transactional, verify the target schema first, dependency-order hierarchical tables, serialize structured JSON values based on target column types, and reconcile imported totals with the manifest.