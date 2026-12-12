# Project conventions

- Read `docs/ROADMAP.md` for long-term context and current phase status. Implement only the explicitly assigned phase.
- Phase 1 requirements are preserved in `docs/PHASE_1.md`; authentication and tenant boundaries are documented in `docs/authentication.md`.

- RelayOps is a pnpm workspace: `apps/web` (Next.js), `apps/api` (NestJS), and `packages/shared` (portable contracts).
- Keep code, comments, documentation, and commit messages in English.
- Use strict TypeScript; avoid `any`, duplicated logic, premature abstractions, and fake business modules.
- Keep database and infrastructure dependencies in the API. Shared contracts must not import framework or server dependencies.
- Use TanStack Query for frontend server state. Keep secrets server-side; only public settings may use `NEXT_PUBLIC_`.
- Prefer small cohesive modules and explicit configuration. Do not introduce microservices, Kubernetes, Nx, or Turborepo.
- Run relevant checks before each commit. Before completing a task run build, lint, typecheck, tests, and formatting checks. Report exact blockers for checks that cannot run.
- Use `pnpm db:generate` after changing the Prisma schema. Commit migrations when introducing database models.

## Git instructions

- Create atomic, focused commits after each meaningful logical stage using Conventional Commits.
- Use the existing Git `user.name` and `user.email`; never modify the Git identity.
- Do not add `Co-authored-by` trailers or list Codex, OpenAI, or any AI agent as a co-author.
- Verify commit author metadata and commit messages after committing.
- Never commit secrets, credentials, `.env` files, `node_modules`, or generated build files.
- Do not rewrite existing history or discard unrelated work.
- Do not push to the remote without explicit user permission.
