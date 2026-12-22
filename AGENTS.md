# AGENTS.md — Coding Guidelines for draft-release

This file provides guidance for agentic coding agents working in this repository.
`draft-release` is a **GitHub Action** written in TypeScript. The compiled bundle
(`dist/index.js`) is committed to the repository and must be rebuilt after source changes.

> **Self-maintenance rule:** After completing any change to the codebase, always review
> and update this file (`AGENTS.md`) if the change affects project structure, commands,
> inputs/outputs, dependencies, coding conventions, testing patterns, tool versions, or
> pre-commit hooks / lint config (`hk.pkl`, `.mise.toml`, and the other lint configs).
> **README rule:** After any change to action inputs or outputs (declared in `action.yml`,
> parsed in `src/context.ts`, or set via `core.setOutput` in `src/main.ts`, `src/release.ts`,
> and `src/notes.ts`), always update the inputs/outputs tables in `README.md` to match.

---

## Project Structure

```bash
src/                      # TypeScript source (entry: index.ts → main.ts)
__tests__/                # Jest test files (<module>.test.ts)
__fixtures__/             # ESM-compatible mock modules for tests
dist/index.js             # Compiled Rollup bundle (committed, do not edit manually)
.github/                  # Workflows, release category config, arbitre, codeql configs
docs/agents/              # Agent docs: issue tracker and domain docs
GLOSSARY.md               # Domain glossary
action.yml                # GitHub Action definition (inputs, outputs, runtime)
rollup.config.ts          # Bundler config (single-file ESM output, bundles all dependencies)
eslint.config.mjs         # ESLint flat config
tsconfig.json             # TypeScript compiler options
jest.config.js            # Jest config (ts-jest, ESM, coverage thresholds)
knip.json                 # knip dead-code config (ignores __fixtures__)
hk.pkl                    # hk hook runner config (amends shared config in lucacome/common)
.mise.toml                # mise tool versions, tasks, and settings (including skill sync)
.ryl.toml                 # YAML lint/format config (used by ryl)
.markdownlint-cli2.yaml   # Markdown lint config (read by rumdl)
.prettierrc.json          # Prettier config (.prettierignore lists ignored paths/types)
.editorconfig             # Editor conventions (lines, indentation, whitespace)
.nvmrc                    # Pinned Node.js version
```

`lib/` is ignored by tooling (`.gitignore`, `.prettierignore`, `hk.pkl`, ESLint) as a
legacy path, but no build step creates it. `tsconfig.json` emits to `./dist`, so never run
`tsc` without `--noEmit` (see Commands).

PR labeler rules come from `lucacome/common` (`labeler.yml`), checked out by
`.github/workflows/labeler.yml`; there is no local `.github/labeler.yml`.

Source modules in `src/`:

| File | Responsibility |
| --- | --- |
| `index.ts` | Entrypoint — imports and calls `run()`; excluded from coverage with `/* istanbul ignore next */` |
| `main.ts` | Orchestration — wires inputs, workflow context, release lookup, notes/version, and outputs |
| `context.ts` | Parses action inputs into `Inputs`; resolves `workflow` or memoized `git` context |
| `release.ts` | GitHub API calls: list releases, create/update release, set release outputs |
| `notes.ts` | Release note generation, section splitting/rebuilding, grouping/collapsing, prefix removal, header/footer templates |
| `version.ts` | SemVer bump calculation from parsed notes and configured labels |
| `category.ts` | Reads categories from the configured release YAML; `exclude.labels` is not applied yet |

---

## Commands

### Install dependencies

```bash
yarn install
# or: mise run install  (task alias: mise run i)
```

Note: `mise install` installs the mise-managed tools, while `mise run install` runs
`yarn install`.

### Build (required after source changes)

```bash
yarn build
# or: mise run build  (task alias: mise run b)
```

`yarn build` deletes `./dist` and builds the single-file bundle `dist/index.js`.

### Type-check

```bash
npx tsc --noEmit
```

`tsconfig.json` includes only `src/`; tests and fixtures are excluded from `tsc` but are
still type-aware in ESLint. Do not run `tsc` without `--noEmit`, because `outDir` is
`./dist` and emitting there would pollute the committed bundle.

### Run tests

```bash
yarn test
# Expands to: NODE_OPTIONS=--experimental-vm-modules NODE_NO_WARNINGS=1 npx jest

yarn test --coverage
# Same with --coverage (needed to enforce the coverage thresholds)
```

> **Note:** `--experimental-vm-modules` is mandatory because the project uses
> `"type": "module"` and Jest requires this flag for ESM support.
>
> Coverage thresholds (80% lines / 70% branches) are only enforced when Jest collects
> coverage; plain `yarn test` does not check them.

### Run a single test file

```bash
NODE_OPTIONS=--experimental-vm-modules NODE_NO_WARNINGS=1 npx jest __tests__/notes.test.ts
```

### Run a single test by name

```bash
NODE_OPTIONS=--experimental-vm-modules NODE_NO_WARNINGS=1 npx jest --testNamePattern "groups renovate dependency"
```

### Lint and format

TypeScript-only scripts (`yarn`):

```bash
yarn lint
# Runs: prettier --check "./**/*.ts" && eslint --max-warnings=0 .

yarn format
# Runs: prettier --write "./**/*.ts" && eslint --fix .
```

Repo-wide via `hk` (`mise`), which is what CI checks:

```bash
mise run lint
# Runs: hk check --all (linters only) — no fixes, checks all repo files
# Task alias: mise run l

mise run format
# Runs: hk fix --all (linters only) — auto-fixes files
# Task alias: mise run fmt
```

Individual linters:

```bash
ryl check .                     # YAML lint; auto-fix with: ryl --fix .
rumdl check "**/*.md"           # Markdown lint; config in .markdownlint-cli2.yaml
gh-actions-lock --verify-local  # Check .github/workflows/actions.lock is complete (offline)
```

- The shared hk config from `lucacome/common` defines the common linters (including `rumdl`,
  `typos`, `ryl`, `arbitre`, and `gh-actions-lock`) and whitelists `arbitre` for `typos`. Add
  repo-specific words in a repo `.typos.toml` if needed; typos merges it with the shared config.
- Prettier scope differs by entry point: `yarn lint`/`yarn format` only target `**/*.ts`,
  while hk's prettier step also checks `.js`/`.mjs` config files (for example
  `eslint.config.mjs` and `jest.config.js`). `.prettierignore` excludes `dist/`, `lib/`,
  `node_modules/`, and JSON/YAML/Markdown; those formats are managed by ryl, rumdl, and jq.
- Tool versions for `ryl`, `eslint`, `knip`, `sort-package-json`, `arbitre`,
  `betterleaks`, `editorconfig-checker`, `gh-actions-lock`, `hk`, `pkl`, `prettier`,
  `rumdl`, and `typos` are managed via mise (`.mise.toml`). Run `mise install` to ensure
  they are available locally.
  Node comes from `.nvmrc` via `idiomatic_version_file_enable_tools`.

### Build + test + format all at once

```bash
yarn all
# Expands to: yarn format && yarn test && yarn build
```

This formats TypeScript and runs repo-wide ESLint; it does not run the repo-wide hk linters.

---

## Pre-commit Hooks (`hk`)

The repository uses [`hk`](https://github.com/jdx/hk) as the git pre-commit hook runner.
`hk.pkl` amends the shared config in `lucacome/common`, which defines the common linters,
excluded paths (`dist`, `lib`, `node_modules`, `.agents`, `*lock.json`), and pre-commit
checks; check `lucacome/common` for the shared list. This repo adds `eslint`, `knip`,
`prettier` (depends on `eslint`), `sort-package-json`, a `check-json` override that excludes
`package.json`, and the pre-commit `build` step.

On every commit (`fix = true`, `stash = "git"`) it runs, in order:

1. **linters** (group) — shared hk linters plus repo-specific `eslint`, `knip`, `prettier`, and `sort-package-json`.
2. **build** — `mise run build` when any `**/*.ts`, `package.json`, `yarn.lock`, `tsconfig.json`, or `rollup.config.ts` file is staged (`exclusive = true`). This keeps `dist/` in sync automatically.
3. **postlint** — `mise run postlint` (`git diff --exit-code`, `exclusive = true`) fails if linters or build left uncommitted changes.
4. **precommit** (group) — shared pre-commit checks: `betterleaks`, `detect-private-key`, `no-commit-to-branch`, `check-added-large-files`, `check-merge-conflict`.

Run `mise run lint` (`hk check --all`) to replicate CI lint checks locally without
committing, or `mise run format` (`hk fix --all`) to auto-fix. The `check` and `fix`
hooks run only the linters (no build/postlint/precommit steps). CI's lint workflow runs
`mise run lint --no-progress --github-annotations` on every pull request.

> **Note:** When changing `hk.pkl` or `.mise.toml` tasks, update this section and the
> Commands section above to match so `AGENTS.md` stays in sync.

---

## TypeScript Configuration

- Target/lib: **ES2022**; module and moduleResolution: **NodeNext** (full ESM)
- `"type": "module"` in `package.json`
- `strict: true` (includes `noImplicitAny` and `strictNullChecks`), `noUnusedLocals: true`,
  `noUnusedParameters: false`, `isolatedModules: true`
- `rootDir: ./src`, `outDir: ./dist`, `declaration: false`, `types: ["node"]`
- Source in `src/`; `__tests__/` and `__fixtures__/` are excluded from `tsc` but included
  in the ESLint project service via `allowDefaultProject` (`__tests__/*.ts`,
  `__fixtures__/*.ts`, `eslint.config.mjs`, `jest.config.js`, `rollup.config.ts`)

---

## Code Style

### Formatting (Prettier)

- **No semicolons**
- **Single quotes** for strings
- **2-space indentation**, no tabs
- **Trailing commas** everywhere (`"trailingComma": "all"`)
- **140-character** line width
- **No spaces** inside object braces: `{key: value}` not `{ key: value }`
- Arrow function parens always: `(x) => x`
- Prettier scope and ignores are described under Lint and format above
- EditorConfig enforces UTF-8, LF line endings, a final newline, and trimmed trailing
  whitespace for all files; 2-space indent for `.ts`, `.tsx`, `.js`, `.jsx`, `.json`,
  `.mjs`, `.md`, `.yml`, `.yaml`, and `.pkl` (the default indent is 4 spaces)

### Imports

- **Always use `.js` extension** for relative imports (NodeNext resolution requirement),
  even when the source file is `.ts`:

  ```ts
  import {Inputs} from './context.js'
  import {getCategories} from './category.js'
  ```

- Group order (no blank lines between groups):
  1. `@actions/*` packages
  2. Other third-party packages (`@docker/actions-toolkit`, `@octokit/openapi-types`, `semver`, `handlebars`, `js-yaml`)
  3. Internal relative imports

- Use **namespace imports** (`* as name`) for `@actions/*` and `semver`;
  use **named imports** for internal modules. `handlebars` uses a default import;
  `@octokit/openapi-types` uses a named alias (`components as OctoOpenApiTypes`);
  `@docker/actions-toolkit` uses named imports (`Util`, `Git`).

- Prefer `import type` for type-only imports. Tests and fixtures follow this; some existing
  `src/` files still import types as values, so new or modified code should use `import type`
  when practical.

### Naming Conventions

- **Variables and functions:** `camelCase` — `releaseData`, `getVersionIncrease`
- **Interfaces and type aliases:** `PascalCase` — `Inputs`, `ReleaseData`, `Category`
- **Source files:** lowercase single-word — `notes.ts`, `release.ts`, `version.ts`
- **Test files:** `<module>.test.ts` mirroring the source module — `notes.test.ts`
- **Fixture files:** `<packageName>.ts` — `github.ts`, `core.ts`
- Boolean action inputs use descriptive names without `is` prefix: `dryRun`, `publish`,
  `groupDependencies`, `removeConventionalPrefixes`
- `camelcase` ESLint rule is disabled — snake_case from GitHub API responses is acceptable

### Types

- Prefer explicit interface/type declarations over inline types in function signatures
- Use non-null assertion (`!`) only when non-null is guaranteed (including by preceding
  `Map.has` logic); prefer narrowing or explicit checks otherwise
- Avoid `any`; if unavoidable in tests, add `// eslint-disable-next-line @typescript-eslint/no-explicit-any`
- Use `core.getInput()` for string inputs, `core.getBooleanInput()` for boolean inputs,
  and `Util.getInputList()` for multi-line list inputs (e.g. `variables`); `collapse-after`
  is parsed with `parseInt(..., 10)` in `src/context.ts`

### Error Handling

Top-level orchestration catches all errors and calls `core.setFailed()`:

```ts
try {
  // main work
} catch (error) {
  if (error instanceof Error) core.setFailed(error.message)
}
```

Only `Error` instances are reported to `core.setFailed()`; non-`Error` thrown values are
currently ignored. Inner utility functions use `core.error()` for errors they report
(`getRelease` logs and rethrows; `generateReleaseNotes` logs and returns whatever body was
built), and `core.debug()` for recoverable/expected failures (e.g. version comparison
fallback):

```ts
try {
  // compare versions
} catch (err) {
  core.debug(`Version comparison error: ${err}`)
  return fallbackValue
}
```

Use optional chaining defensively for API responses: `response?.data?.html_url`.

### Comments and Documentation

- Exported functions should have a JSDoc comment describing their purpose, with `@param`
  for each parameter and `@returns` when returning a value. Some existing exports have
  incomplete JSDoc; new or updated exported functions should follow the full convention.
  Example:

  ```ts
  /**
   * Generates release notes for the given tag range.
   * @param inputs - Parsed action inputs
   * @param releaseData - Current release metadata
   * @returns Markdown-formatted release notes string
   */
  ```

- Use `//` inline comments for non-obvious logic, regex explanations, and algorithmic phases

- Use section comments for major phases in complex functions:
  `// First pass: gather update information`

- Use `/* istanbul ignore next */` to exclude unreachable branches from coverage

---

## Testing Patterns

### Jest / ESM Configuration

- `jest.config.js` uses ts-jest with `useESM: true`, `extensionsToTreatAsEsm: ['.ts']`,
  `resolver: 'ts-jest-resolver'`, `testEnvironment: 'node'`, `clearMocks: true`, and
  `testMatch: ['**/*.test.ts']`
- Coverage thresholds are 80% lines / 70% branches globally; they only apply when Jest is
  run with `--coverage`
- `jest.config.js` is Prettier-formatted via hk; `eslint-plugin-jest` recommended rules
  are enabled

### Mock Setup

Jest ESM requires `jest.unstable_mockModule()` to be called **before** importing the
modules that depend on the mocked modules. Mock implementations commonly live in
`__fixtures__/`, but tests may also mock local modules directly. A typical mocked test
looks like this:

```ts
import {jest, describe, expect, it, beforeEach} from '@jest/globals'
import type {MyType} from '../src/myModule.js'

// 1. Import fixtures
import * as githubfix from '../__fixtures__/github.js'
import * as corefix from '../__fixtures__/core.js'

// 2. Register mocks before dynamically importing dependent modules
jest.unstable_mockModule('@actions/github', () => githubfix)
jest.unstable_mockModule('@actions/core', () => corefix)

// 3. Dynamically import after mocks are registered
const github = await import('@actions/github')
const core = await import('@actions/core')
const {myFunction} = await import('../src/myModule.js')
```

Tests that do not mock modules (e.g. `__tests__/category.test.ts`) can use normal static
imports. Mock only the modules a test needs (e.g. `__tests__/version.test.ts` mocks only
`../src/category.js`).

### Test Structure

- `describe()` blocks group tests by exported function name
- `it()` is used for all test cases (not `test()`)
- Mocks are cleared automatically before each test by `clearMocks: true`; existing tests
  also call `jest.clearAllMocks()` in `beforeEach`, but new tests do not need to duplicate it
- Use `jest.spyOn(gh.rest.repos, 'method').mockResolvedValue(mockResponse)` for API mocking
- Large markdown fixture strings are defined at module scope and reused across test cases
- Test data objects are typically defined inline per test (or as shared `Inputs` constants
  like `baseInputs`/`workflowInputs` where convenient)

---

## Key Dependencies

| Package | Purpose |
| --- | --- |
| `@actions/core` | Inputs, outputs, logging (`core.info`, `core.setFailed`, etc.) |
| `@actions/github` | Octokit GitHub API client and Action context |
| `@docker/actions-toolkit` | `Util.getInputList` for multi-value inputs (e.g. `variables`) and `Git.context()` for `context: git` |
| `@octokit/openapi-types` | TypeScript types for GitHub API responses (e.g. `release` schema) |
| `@types/semver` | TypeScript types for `semver` |
| `semver` | Semantic version parsing and comparison |
| `handlebars` | Template interpolation for header/footer strings |
| `js-yaml` | Parses `.github/release.yml` for release categories |

Rollup bundles **all** dependencies into the single committed `dist/index.js` output;
there are no externals. Adding or changing dependencies can change the bundle, so rebuild
with `yarn build`.

---

## Action Reference

### Inputs (from `action.yml`)

| Input | Default | Description |
| --- | --- | --- |
| `github-token` | `${{ github.token }}` | GitHub API token |
| `major-label` | `change` | PR label triggering a major bump |
| `minor-label` | `enhancement` | PR label triggering a minor bump |
| `notes-header` | `''` | Handlebars template prepended to release notes |
| `notes-footer` | `''` | Handlebars template appended to release notes |
| `variables` | `''` | Newline-separated `KEY=VALUE` pairs for templates |
| `collapse-after` | `0` | Collapse sections with more than N entries (0 = off) |
| `group-dependencies` | `true` | Group dependency PRs by package name |
| `remove-conventional-prefixes` | `false` | Strip `feat:`, `chore:`, etc. from PR titles |
| `publish` | `false` | Publish the release (remove draft flag) |
| `config-path` | `.github/release.yml` | Path to release category config |
| `context` | `workflow` | Context for deriving versions (`workflow` or `git`) |
| `dry-run` | `false` | Run without creating/updating a release |

### Outputs

| Output | Description |
| --- | --- |
| `version` | Computed next version (e.g. `v1.2.3`) |
| `previous-version` | Latest published release tag |
| `release-notes` | Full Markdown release notes |
| `release-url` | HTML URL of the created/updated release |
| `release-id` | Numeric ID of the release |
| `release-sections` | JSON object where keys are category labels and values are arrays of markdown bullet items |
| `release-header` | Rendered header string |
| `release-footer` | Rendered footer string |

Output ownership: `previous-version` and `version` are set in `src/main.ts`;
`release-notes`, `release-id`, and `release-url` in `src/release.ts`; `release-header`,
`release-footer`, and `release-sections` in `src/notes.ts`. `release-header` and
`release-footer` are only set when the corresponding input is non-empty; `release-id` and
`release-url` are empty in dry-run mode.

---

## Important Notes

- **Run `mise run lint` after every change**, not only after TypeScript changes — the shared
  hk linters also cover Markdown, YAML, JSON, Pkl, symlinks, and whitespace, and CI runs
  `mise run lint` on every pull request. The `pre-commit` hook only lints staged files
  at commit time, so it is not a substitute during a working session. Use
  `mise run format` to auto-fix and inspect the diff.
- **Always rebuild `dist/` after changing source files** — GitHub Actions runs the
  committed `dist/index.js`, not the TypeScript sources directly. The pre-commit hook does
  this automatically when relevant files are staged; when working without hooks run
  `yarn build` manually. Never edit `dist/` by hand.
- **Do not run `tsc` without `--noEmit`** — `tsconfig.json` has `outDir: "./dist"`; use
  `npx tsc --noEmit` for type-checking.
- **Node.js** — the version is pinned in `.nvmrc` (currently `24.24.0`). `.mise.toml` reads
  it from that file (`idiomatic_version_file_enable_tools`), CI installs it with
  `actions/setup-node` using `node-version-file: .nvmrc`, and `action.yml` declares the
  runtime in `runs.using` (`node24`). `package.json` declares `engines.node` as
  `>=24.21.0`. When upgrading Node, keep `.nvmrc`, `runs.using`, and `engines` in sync.
- **Yarn (Berry)** is the package manager (`packageManager: yarn@4.19.0`); do not use `npm`
  or `pnpm`.
- The `dist/` directory is committed and must be kept in sync with `src/`. CI's
  `check-dist` workflow rebuilds `dist/` and fails if it differs.
- ESLint is configured with `--max-warnings=0` in the `yarn lint`/`yarn eslint` scripts —
  all lint warnings are treated as errors.
- `camelcase` ESLint rule is disabled to allow snake_case from GitHub API responses.

---

## Agent docs and skills

### Issue tracker

Issues live in GitHub Issues (`lucacome/draft-release`) via the `gh` CLI. See
`docs/agents/issue-tracker.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`. The domain vocabulary is in `GLOSSARY.md`;
if `docs/adr/` is added, read relevant ADRs before changing the affected area.

### Agent skills

Agent skills are managed by mise. `.mise.toml` enables skill sync (`auto_sync = true`,
`prune = true`), which creates local skill links and manifest entries under `.agents/skills/`
(these generated files are local and excluded from this checkout). Add third-party skills
with `mise skills add`.

This project uses mise for its tools, environment variables and tasks. Run `mise status`
before adding a version manager, an `.envrc`, or a Makefile target.
