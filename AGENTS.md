# CraftForge — Contributor & Agent Guidelines

## Mandatory Testing Rule

**Always write tests for every new feature and always run the full test suite after any new feature or code change.**

Every new feature, UI component, store/state change, utility, asset/template addition, service worker update, or bug fix MUST:
1. Include new or updated automated tests covering the changed behavior (happy paths, edge cases, and regression cases).
2. Run the full test suite (`npm test`) **after** the feature/change is implemented and pass with zero failures and zero skipped tests.
3. Pass TypeScript type-checking and the production build (`npm run build`) with zero errors.

Work is **never** complete—and must not be committed, pushed, or reported as finished—until the combined check passes:

```bash
npm run check
```

(`npm run check` runs `npm test && npm run build`. This same check is enforced on every push and pull request in `.github/workflows/test.yml`.)

## Test Commands

| Command | Purpose |
| --- | --- |
| `npm test` | Run the full Vitest suite once (`vitest run`) |
| `npm run test:watch` | Run Vitest in interactive watch mode |
| `npm run test:coverage` | Run Vitest with `@vitest/coverage-v8` coverage report |
| `npm run build` | Type-check (`tsc`) and build the production bundle (`vite build`) |
| `npm run check` | Run `npm test && npm run build` |

## Test Stack & Conventions

- **Runner & environment**: Vitest (`vitest.config.ts`, merging `vite.config.ts`) running in `jsdom` with `@vitest/coverage-v8`.
- **Component testing**: `@testing-library/react`, `@testing-library/user-event`, and `@testing-library/jest-dom/vitest`.
- **Test placement**: Co-locate tests in `__tests__/` directories alongside the code under test (e.g., `src/store/__tests__/`, `src/components/__tests__/`, `src/utils/__tests__/`, `src/__tests__/`), named `*.test.ts` or `*.test.tsx`.
- **Global test setup** (`src/test/setup.ts`):
  - Registers `@testing-library/jest-dom/vitest` matchers.
  - Runs React Testing Library `cleanup()` and clears `localStorage` / `sessionStorage` in `afterEach`.
  - Provides configurable/overridable jsdom defaults for `localStorage`, `matchMedia`, `ResizeObserver`, `HTMLCanvasElement.prototype.getContext('2d')` & `toDataURL`, `AudioContext` / `webkitAudioContext`, `navigator.clipboard`, `Element.prototype` pointer capture methods, `Element.prototype.scrollIntoView`, and `window.scrollTo`.
- **TypeScript strictness**: `tsconfig.json` enforces `strict`, `noUnusedLocals`, and `noUnusedParameters` across `src/` (including tests). Keep test files strictly typed and free of unused variables.
- **No skipped or weakened tests**: Do not commit `.skip`, `.only`, or weakened assertions to make a suite pass. Fix the underlying bug or update expectations intentionally when product behavior changes.
- **Offline testing**: Use `?local=1` for local/offline gameplay flows that should not hit live Firestore, and mock network calls (`fetch`) cleanly in unit/integration tests.
