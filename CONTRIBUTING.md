# Contributing to @spbeck/fetch-jsonapi

Thank you for your interest in contributing to `@spbeck/fetch-jsonapi`!

## Code of Conduct

This project adheres to the [Contributor Covenant Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

## Questions & Proposals

For usage questions, Standard Schema adapters, or larger feature ideas, please open a thread in [GitHub Discussions](https://github.com/spcbeck/fetch-jsonapi/discussions) before opening a pull request.

## Local Setup & Verification

Requires **Node.js `>= 20.19.0`**.

```sh
git clone https://github.com/spcbeck/fetch-jsonapi.git
cd fetch-jsonapi
npm ci
npm run typecheck
npm run build
npm test
```

## Guidelines

- **Zero runtime dependencies:** Only use Web-standard `fetch`, `Headers`, `URLSearchParams`, and `URL` in `src/` (`tsconfig.build.json` sets `"types": []`).
- **Strict TypeScript:** All code must pass under `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `verbatimModuleSyntax` with **zero `any`** and **zero unsafe `as` type assertions** (only `as const`). Narrow `unknown` inputs with runtime type guards.
- **Tests:** Add Vitest specs in `tests/` for every new helper, parser, hydration rule, or client option.

## Pull Request Process

1. Fork the repository and create a branch from `main` (e.g. `feat/short-description` or `fix/short-description`).
2. Follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
3. Ensure `npm run typecheck`, `npm run build`, and `npm test` pass locally.
4. Open a pull request against `main` describing the motivation and changes.

## Security Issues

Please report security vulnerabilities privately to `spbeck@gmail.com` rather than opening a public issue.
