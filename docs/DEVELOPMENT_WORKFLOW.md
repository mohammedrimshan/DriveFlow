# DriveFlow development workflow

## Planning and approvals

Use ChatGPT for requirements, architecture, and technical planning. Use Codex for codebase inspection, implementation, and testing. Ask for clarification when requirements are missing or ambiguous.

Work on one approved phase or step at a time. Inspect the relevant implementation first and explain substantial changes before making them. Keep the change limited to the approved scope.

1. Establish requirements and business rules.
2. Review the existing implementation and reusable components.
3. Design database entities and relationships and obtain approval.
4. Design API contracts against the approved database design and obtain approval before implementation.
5. Implement the domain layer, then infrastructure, application, and presentation.
6. Register dependencies and integrate through the normal application entry points.
7. Run essential checks and regressions, then update documentation and carry out approved Git operations.

## Coding conventions

- Preserve module boundaries and keep business rules separate from HTTP and database details. Follow SOLID principles, existing names, and existing folder structures.
- Use strict TypeScript, repository interfaces, and constructor dependency injection. Reuse established shared utilities and services, and keep abstractions proportional to the change.
- Use Zod for route validation and shared error and response helpers. Use centralized enums for HTTP status codes, error codes, error messages, and success messages.
- Keep configuration, constants, and message templates separate from business logic.

## Validation and security

Run relevant type checks and essential tests after implementation. Select checks based on the affected modules and include regressions for existing behavior the change touches. From `backend/`, use the existing scripts as applicable. Each command below is a separate PowerShell-compatible line.

```powershell
pnpm typecheck
pnpm typecheck:scripts
pnpm typecheck:tests
pnpm test:unit
pnpm test:integration
pnpm test
```

- Preserve authentication, authorization, CSRF protection, and session checks. Never bypass validation or authorization or expose passwords, tokens, secrets, or sensitive personal information.
- Obtain explicit permission before reading or modifying actual `.env` files. Use checked-in example files for configuration reference.
- Obtain approval before modifying database records, collections, or indexes. Integration tests connect to and clear collections in the configured test database. Run them only with approval for those writes and against a dedicated test database.
- Obtain approval before installing or upgrading dependencies.
- Report changed files, validation results, limitations, and pending work after each task.

## Git and command locations

- Use `main` as the stable branch and `develop` as the integration branch. Use dedicated feature or documentation branches for scoped work based on `develop`. Integrate reviewed changes into `develop`, then merge into `main` for an approved release.
- Obtain explicit approval before committing, pushing, merging, or deleting a branch.
- Run Git commands from the project root and backend commands from `backend/`. Keep every command on one physical line in PowerShell.

```powershell
git status --short --branch
git diff --check
```
