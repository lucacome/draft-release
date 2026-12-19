# AGENTS.md — Coding Guidelines for draft-release

This file provides guidance for agentic coding agents working in this repository.
`draft-release` is a **GitHub Action** written in TypeScript. The compiled bundle
(`dist/index.js`) is committed to the repository and must be rebuilt after source changes.

> **Self-maintenance rule:** After completing any change to the codebase, always review
> and update this file (`AGENTS.md`) if the change affects project structure, commands,
> inputs/outputs, dependencies, coding conventions, testing patterns, or pre-commit
> hooks / lint config (`hk.pkl`, `.mise.toml`) documented here.
> **README rule:** After any change to action inputs or outputs (in `action.yml` or
> `src/context.ts`), always update the inputs/outputs tables in `README.md` to match.

---

## Project Structure

```bash
src/              # TypeScript source (entry: index.ts → main.ts)
__tests__/        # Jest test files (<module>.test.ts)
__fixtures__/     # ESM-compatible mock modules for tests
dist/             # Compiled Rollup bundle (committed, do not edit manually)
lib/              # tsc output from manual type-checks (gitignored, not used at runtime)
.github/          # Workflows, release category config, jactionlint config
docs/agents/      # Agent skill configuration (issue tracker, domain docs)
docs/adr/         # Architecture decision records
GLOSSARY.md       # Domain glossary
action.yml        # GitHub Action definition
rollup.config.ts  # Bundler config (ES module output)
eslint.config.mjs # ESLint flat config
tsconfig.json     # TypeScript compiler options
jest.config.js    # Jest config (ts-jest, ESM, coverage thresholds)
knip.json         # knip dead-code config (ignores __fixtures__)
hk.pkl            # hk hook runner config (pre-commit, check, fix)
.ryl.toml         # YAML lint/format config (used by ryl)
.markdownlint-cli2.yaml # Markdown lint config
.editorconfig     # Editor conventions (lines, indentation, whitespace)
```

Source modules in `src/`:

| File | Responsibility |
| --- | --- |
| `index.ts` | Entrypoint — calls `run()` |
| `main.ts` | Orchestration — generates notes (regenerating for an existing tag), computes the version, publishes, sets outputs |
| `context.ts` | Parses action inputs into `Inputs` interface |
| `release.ts` | Release selection and GitHub API calls: list/create/update releases |
| `notes.ts` | Deep release-notes module: one GitHub request per generation, structured sections, bump/version, header/footer rendering |
| `markdown.ts` | Internal release-notes Markdown transforms (sections, prefixes, dependency grouping, collapse, rebuild) |
| `category.ts` | Reads `.github/release.yml` for PR label categories |

---

## Commands

### Install dependencies

```bash
yarn install
# or: mise run install  (alias: mise i)
```

### Build (required after source changes)

```bash
yarn build
# or: mise run build  (alias: mise run b)
```

### Run all tests

```bash
yarn test
# Expands to: NODE_OPTIONS=--experimental-vm-modules NODE_NO_WARNINGS=1 npx jest
```

### Run a single test file

```bash
NODE_OPTIONS=--experimental-vm-modules NODE_NO_WARNINGS=1 npx jest __tests__/notes.test.ts
```

### Run a single test by name

```bash
NODE_OPTIONS=--experimental-vm-modules NODE_NO_WARNINGS=1 npx jest --testNamePattern "groups renovate dependency"
```

### Lint TypeScript (check only)

```bash
yarn lint
# Runs: prettier --check && eslint --max-warnings=0
# or: mise run lint  (alias: mise run l)  — runs hk check --all
```

### Format TypeScript (auto-fix)

```bash
yarn format
# Runs: prettier --write && eslint --fix
# or: mise run format  (alias: mise run fmt)  — runs hk fix --all
```

### Lint YAML files

```bash
ryl check .
# Config: .ryl.toml (120-char line limit with .github/ exempt, honors .gitignore,
# double-quoted strings)
# To auto-fix: ryl --fix .
```

### Lint Markdown files

```bash
markdownlint-cli2 "**/*.md"
# Config: .markdownlint-cli2.yaml (ignores .github/**, node_modules/**, .agents/**)
# To auto-fix: markdownlint-cli2 --fix "**/*.md"
```

### Spell check

```bash
codespell --ignore-words-list=commitish --quiet-level=7 --skip=./dist/**,./lib/**,./node_modules/**
# Note: "commitish" is intentionally ignored (it is a real Git term)
```

### Build + test + format all at once

```bash
yarn all
# Expands to: yarn format && yarn test && yarn build
```

> **Note:** `--experimental-vm-modules` is mandatory because the project uses
> `"type": "module"` and Jest requires this flag for ESM support.
>
> **Note:** `yamllint` (via `ryl`), `markdownlint-cli2`, `codespell`, `typos`, `knip`, and `hk` are managed via
> mise (`.mise.toml`). Run `mise install` to ensure they are available locally.

---

## Pre-commit Hooks (`hk`)

The repository uses [`hk`](https://github.com/jdx/hk) (configured in `hk.pkl`) as the
git pre-commit hook runner. Excluded paths: `dist`, `lib`, `node_modules`, `.agents`,
`*lock.json`. On every commit (`fix = true`, `stash = "git"`) it runs, in order:

1. **build** — `mise run build` when any `**/*.ts`, `package.json`, `yarn.lock`,
    `tsconfig.json`, or `rollup.config.ts` file is staged (`exclusive = true`). This keeps
    `dist/` in sync automatically.
2. **linters** (group) — prettier (runs after eslint via `depends`), eslint, knip,
    YAML via `ryl` (`ryl` lint, plus `ryl_format`, `ryl_markdown`, `ryl_markdown_format`),
    `jactionlint` (Actions lint, config `.github/jactionlint.yaml`), markdownlint
    (`markdownlint-cli2`), codespell (ignores `commitish`, skips `dist/**`, `lib/**`,
    `node_modules/**`), typos, sort-package-json, pkl-lint (`pkl_format`), mise,
    trailing-whitespace, end-of-file-fixer (`newlines`), fix-smart-quotes, mixed-line-ending,
    check-json (`jq`, excludes `package.json`), check-symlinks, destroyed-symlinks,
    editorconfig-checker, check-case-conflict
3. **postlint** — `mise run postlint` (`git diff --exit-code`, `exclusive = true`) fails if
    linters left uncommitted changes
4. **precommit** (group) — betterleaks secret scan, detect-private-key, no-commit-to-branch,
    check-added-large-files, check-merge-conflict

Run `mise run lint` (`hk check --all`) to replicate CI lint checks locally without
committing, or `mise run format` (`hk fix --all`) to auto-fix. The `check` and `fix`
hooks run only the `linters` group (no build/postlint/precommit steps).

> **Note:** When changing `hk.pkl` or `.mise.toml` tasks, update this section and the
> Commands section above to match so `AGENTS.md` stays in sync.

---

## TypeScript Configuration

- Target: **ES2022**, module system: **NodeNext** (full ESM)
- `strict: true`, `noImplicitAny: true`, `strictNullChecks: true`
- `noUnusedLocals: true` — unused **local variables** are a compile error
- `noUnusedParameters: false` — unused function parameters are **allowed**
- `isolatedModules: true`
- Source in `src/`; `__tests__/` and `__fixtures__/` are excluded from `tsc`
  but included in the ESLint project service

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
- Prettier only formats `.ts` files; JSON/YAML/Markdown are not Prettier-managed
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
  2. Other third-party packages (`semver`, `handlebars`, `js-yaml`)
  3. Internal relative imports
- Use **namespace imports** (`* as name`) for `@actions/*` and `semver`;
  use **named imports** for internal modules
- Use `import type` for type-only imports

### Naming Conventions

- **Variables and functions:** `camelCase` — `releaseData`, `generateReleaseNotes`
- **Interfaces and type aliases:** `PascalCase` — `Inputs`, `ReleaseData`, `Category`
- **Source files:** lowercase single-word — `notes.ts`, `release.ts`, `markdown.ts`
- **Test files:** `<module>.test.ts` mirroring the source module — `notes.test.ts`
- **Fixture files:** `<name>.ts` — `github.ts`, `core.ts`, `markdown.ts`
- Boolean action inputs use descriptive names without `is` prefix: `dryRun`, `publish`,
  `groupDependencies`, `removeConventionalPrefixes`

### Types

- Prefer explicit interface/type declarations over inline types in function signatures
- Use non-null assertion (`!`) only when type narrowing already guarantees non-null
- Avoid `any`; if unavoidable in tests, add `// eslint-disable-next-line @typescript-eslint/no-explicit-any`
- `camelcase` ESLint rule is disabled — snake_case from GitHub API responses is acceptable
- Use `core.getInput()` for string inputs and `core.getBooleanInput()` for boolean inputs

### Error Handling

Top-level orchestration catches all errors and calls `core.setFailed()`:

```ts
try {
  // main work
} catch (error) {
  if (error instanceof Error) core.setFailed(error.message)
}
```

Inner utility functions use `core.error()` for non-fatal errors and `core.debug()` for
recoverable/expected errors:

```ts
} catch (e) {
  core.error(`Error while generating release notes: ${e}`)
}
} catch (err) {
  core.debug(`Version comparison error: ${err}`)
  return fallbackValue
}
```

Use optional chaining defensively for API responses: `response?.data?.html_url`.

### Comments and Documentation

- All exported public functions must have a **JSDoc comment** with `@param` and `@returns`:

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

### ESM Mock Setup

Jest ESM requires `jest.unstable_mockModule()` called **before** any dynamic imports.
All tests follow this structure:

```ts
import {jest, describe, expect, it, beforeEach} from '@jest/globals'
import type {MyType} from '../src/myModule.js'

// 1. Import fixtures
import * as githubfix from '../__fixtures__/github.js'
import * as corefix from '../__fixtures__/core.js'

// 2. Register mocks before dynamic imports
jest.unstable_mockModule('@actions/github', () => githubfix)
jest.unstable_mockModule('@actions/core', () => corefix)

// 3. Dynamically import after mocks are registered
const github = await import('@actions/github')
const {myFunction} = await import('../src/myModule.js')
```

### Test Structure

- `describe()` blocks group tests by exported function name
- `it()` is used for all test cases (not `test()`)
- Use `beforeEach()` to reset mock state: `jest.clearAllMocks()` (Jest also has
  `clearMocks: true` configured globally)
- `jest.config.js` uses ts-jest with `useESM: true` and enforces coverage thresholds of
  80% lines / 70% branches globally
- Use `jest.spyOn(gh.rest.repos, 'method').mockResolvedValue(mockResponse)` for API mocking
- Large markdown fixture strings are defined at module scope and reused across test cases
- Test data objects are typically defined inline per test (not shared fixtures)

---

## Key Dependencies

| Package | Purpose |
| --- | --- |
| `@actions/core` | Inputs, outputs, logging (`core.info`, `core.setFailed`, etc.) |
| `@actions/github` | Octokit GitHub API client and Action context |
| `@docker/actions-toolkit` | `Util.getInputList` for multi-value inputs (e.g. `variables`) |
| `@octokit/openapi-types` | TypeScript types for GitHub API responses (e.g. `release` schema) |
| `semver` | Semantic version parsing and comparison |
| `handlebars` | Template interpolation for header/footer strings |
| `js-yaml` | Parses `.github/release.yml` for release categories (runtime dep, bundled by Rollup) |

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
| `remove-conventional-prefixes` | `false` | Strip `feat:`, `chore:`, etc. from dep PR titles |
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

---

## Important Notes

- **Run `mise run lint` after every change**, not only after TypeScript changes — the
  `linters` group also covers Markdown, YAML, JSON, Pkl, symlinks, and whitespace, and CI
  runs `mise run lint` on every pull request. The `pre-commit` hook only lints staged files
  at commit time, so it is not a substitute during a working session.
- **Always rebuild `dist/` after changing source files** — GitHub Actions runs the
  committed `dist/index.js`, not the TypeScript sources directly. The pre-commit hook
  does this automatically; when working without hooks run `yarn build` manually.
- **Node.js** — the version is pinned in `.nvmrc`. `.mise.toml` reads it from that file
  (`idiomatic_version_file_enable_tools`), CI installs it with `actions/setup-node` using
  `node-version-file: .nvmrc`, and `action.yml` declares the runtime in `runs.using`. When
  upgrading Node, keep `.nvmrc`, `runs.using`, and `engines` in `package.json` in sync.
- **Yarn (Berry)** is the package manager; do not use `npm` or `pnpm`.
- The `dist/` directory is committed and must be kept in sync with `src/`. CI has a
  `check-dist` workflow that fails if `dist/` is out of date.
- ESLint is configured with `--max-warnings=0` — all lint warnings are treated as errors.
- `camelcase` lint rule is disabled to allow snake_case from GitHub API responses.
- There are no `.cursor/rules/`, `.cursorrules`, or `.github/copilot-instructions.md` files.

---

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`lucacome/draft-release`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Single-context. See `docs/agents/domain.md`.
