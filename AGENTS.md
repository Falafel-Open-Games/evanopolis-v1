# Evanopolis V1 - Agent Notes

This file is the Codex-facing source of truth for workflow and engineering
constraints in this repo.

## Workflow Notes

- For PR workflow and version control guidance, use `jj` (not git).
- Always track PR bookmarks with origin using `jj bookmark track <branch-name>@origin`.
- Push is the final step and is done by the user (keyed); do not run `jj git push` yourself.
- When cutting a PR, pick a branch name yourself and track the bookmark with origin without asking.
- Commit messages must use a one-line Conventional Commit summary, then a blank line, then a fuller descriptive summary.
- Use `jj describe` to finalize PR changes instead of `jj commit` to avoid creating a new empty revision.
- When writing multi-line messages with `jj describe -m`, use a literal blank line inside the quoted string. Do not type `\n` or `\\n`.
- Never pass Markdown backticks (or shell substitutions such as `$()`) inside a
  double-quoted shell argument for `gh pr create`, `gh pr edit`, or similar
  commands: the shell will execute them. Use plain text without backticks, or
  prepare a body file safely and pass it with `--body-file`. After creating or
  editing a PR, read the rendered body back with `gh pr view` and correct it
  before continuing if any content was lost or interpreted.
- If a repo or app has a build-id sync step equivalent to `just sync-build-id`, run it before opening a PR.
- Before "commit and main" or any review publish flow, run `just sync-review-version` so the web wrapper version label matches the current `jj` change id.

## Landing PRs From Other Agents

- When the user asks to accept or incorporate open GitHub PRs, preserve normal
  team PR semantics by default: land the PR branch/commits so GitHub can
  recognize the PR as merged.
- Do not copy/transplant a PR payload into a fresh commit unless the user agrees
  to that tradeoff first.
- If generated or review-label files conflict, such as `BUILD_VERSION` or web
  wrapper cache-busting labels, resolve those files in favor of the current
  `main` state while landing the PR branch.
- After all requested PRs are landed and conflicts are resolved, run
  `just sync-review-version` once so the final review labels match the landed
  `jj` change.
- If preserving PR ancestry is impossible or unusually risky, stop and explain
  the options before changing history or closing PRs.

## Bug Report Handling

- When the user reports a bug, do not jump to "maybe this fixes it" code changes.
- First reproduce, inspect logs/state, add narrow instrumentation if needed, and explain what is known versus still hypothetical.
- Treat speculative fixes as the wrong kind of proactivity. Only change behavior after the cause is understood or after explicitly agreeing to an experiment.

## GDScript Preferences

Apply these in Godot code unless a local file or subsystem already has a stronger established pattern:

- Avoid type inference syntax like `:=`.
- Use explicit types to prevent Variant inference warnings.
- Prefer fail-fast checks for required nodes; avoid silent `null` guards.
- Use asserts and fail-fast behavior instead of defensive early returns when invariants are under our control.
- Use direct autoload access when the dependency is required.
- Avoid redundant clamps when UI options are controlled and aligned with code enums.
- Avoid variable names that shadow Node properties such as `name`, `owner`, or `hash`.
- Use 4-space indentation.
- Prefer `snake_case` for variables and functions and `PascalCase` via `class_name` for Godot classes.
