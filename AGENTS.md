# DriveFlow project instructions

## Project overview

DriveFlow is a driving-school ERP. The backend uses Node.js, Express 5, TypeScript, MongoDB, Mongoose, Zod, TSyringe, and pnpm. The planned frontend uses React and TypeScript.

The backend follows a modular monolith architecture with Clean Architecture boundaries.

## Coding standards

- Follow SOLID principles and maintain separation of concerns across the domain, application, infrastructure, and presentation layers.
- Use repository interfaces and constructor dependency injection.
- Follow existing naming conventions and folder structures.
- Use strict TypeScript and avoid unnecessary `any` types.
- Use the centralized `ErrorCode`, `ErrorMessage`, `SuccessMessage`, and `HttpStatusCode` enums in `backend/src/shared/constants/enums/`.
- Keep configuration, constants, and message templates separate from business logic.
- Reuse existing utilities and services. Avoid duplication, unnecessary abstractions, and overengineering.

## Security rules

- Preserve existing authentication, authorization, CSRF protection, and session security.
- Never expose passwords, tokens, secrets, or sensitive personal information.
- Never read or modify actual `.env` files without explicit permission.
- Never modify database records, collections, or indexes without approval.
- Never bypass validation or authorization to make functionality work.

## Development workflow

- Work on one approved phase or step at a time.
- Inspect relevant existing files before implementation and explain proposed changes before making substantial modifications.
- Keep changes within the approved scope.
- Do not install or upgrade dependencies without approval.
- Run relevant type checks and essential tests after implementation.
- Do not commit, push, merge, or delete Git branches without explicit approval.
- Use PowerShell-compatible commands. When providing terminal commands, keep each command on a single physical line.
- After each task, report changed files, validation results, limitations, and pending work.
- Ask for clarification when a business requirement is missing or ambiguous. Do not invent business requirements.

ChatGPT supports requirements, architecture, and technical planning. Codex handles codebase inspection, implementation, and testing.

## Current project status

- Authentication, Master Data, and Health are implemented.
- Student Registration and Profile Management is in design.
- Phase 1 (requirements and business rules) is complete.
- Phase 2 (existing implementation review) is complete.
- Phase 3 (database design and relationships) has yet to start.
- Begin student module implementation only after approval of both the database design and the API contracts.
