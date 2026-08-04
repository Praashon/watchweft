# Contributing to WatchWeft

Thank you for contributing to WatchWeft. Before opening a pull request, read [AGENTS.md](AGENTS.md) and [WATCHWEFT_BLUEPRINT.md](WATCHWEFT_BLUEPRINT.md).

## Engineering Standards

- Follow the milestone-by-milestone roadmap in [docs/MILESTONES.md](docs/MILESTONES.md).
- Use `pnpm` only; do not introduce `npm` or `yarn` lockfiles.
- Keep TypeScript in strict mode (`no explicit any`, no `@ts-ignore`, Zod validation at system boundaries).
- Keep route handlers thin; place business logic in services and source logic in adapters.
- Never call raw `fetch()` or Playwright navigation on user-controlled URLs outside the SSRF-safe transport (implemented in Milestone 2).
- Add unit, integration, and failure-state tests for every change.

## Verification Checklist

Run these checks locally before submitting changes:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Licensing

By contributing, you agree that your contributions will be licensed under the [Apache License, Version 2.0](LICENSE). Include `// SPDX-License-Identifier: Apache-2.0` on new TypeScript and JavaScript source files.
