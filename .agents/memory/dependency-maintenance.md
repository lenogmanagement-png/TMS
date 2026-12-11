---
name: Dependency maintenance
description: pnpm behavior to account for when applying workspace security updates
---

Use recursive updates with an explicit transitive depth when refreshing
vulnerable indirect dependencies, and inspect the workspace configuration diff.

**Why:** In this workspace, a recursive targeted update without `--depth Infinity`
left vulnerable transitive resolutions unchanged. pnpm also reserialized the
workspace YAML and removed its explanatory comments while keeping its settings.

**How to apply:** Prefer direct-parent upgrades first, then refresh affected
transitives with `pnpm update -r --depth Infinity`. Verify the one-day release
delay, platform exclusions, and existing overrides remain intact after pnpm
rewrites the workspace configuration.
