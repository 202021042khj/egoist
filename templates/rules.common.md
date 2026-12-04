## Common code rules (egoist rules.common)

Rules for React + TypeScript projects, whatever the styling approach (CSS Modules, styled-components, Tailwind) or framework (Vite SPA, Next.js). The rules checker (`rules.common.json`) uses the sentences below as its sources, so when you edit a sentence, edit the matching rule's `doc` too.

### Files and folders

- Do not define hooks in component (`.tsx`) files. Put a hook in a `use*.ts` file near the components that use it (`use*.tsx` if it returns JSX; file name = hook name).
- Component files export only components (and types). Exporting hooks, Context objects, utility functions or constants alongside makes Fast Refresh reload the whole page.
- Keep re-export (barrel) files without JSX as `.ts`.
- Put each Context object in its own `*Context.ts` file, and keep the Provider component (`*Provider.tsx`) and the reading hook (`use*.ts`) in separate files as well.
- Give the three Context files the same prefix (`ThemeContext.ts` · `ThemeProvider.tsx` · `useTheme.ts`).
- `lib/` holds only functions and constants, never hooks or `.tsx` files.
- `hooks/` holds only hooks (functions and constants go in `lib/`).
- `constants/` holds only values, never functions (calculations go in `lib/`).
- Put each loading skeleton in its own `*Skeleton.tsx` file.
- Name component files in PascalCase, matching the exported component.
- A file does not export several section components (small parts used only in that file stay unexported at the bottom).
- Independent section components of a screen use the `…Section` suffix.
- Move calculations shared by several components to `lib.ts`, filters, options and static data to `constants.ts`, and temporary data to `mockData.ts`.
- API files hold only calls and request and response types (no label tables or conversion logic).
- Call each request through a single data hook, and have every other place reuse that hook.

### Code style

- Write components and functions as `const X = (...) => {}` arrow functions; do not use `function` declarations.
- Export `export default` separately by name after the `const` declaration.
- Use `map` · `filter` · `reduce` · `flatMap` instead of `for` loops for simple iteration (loops that must stop early are the exception).
- Name props after the variable or function being passed (`onX={onX}`, `setX={setX}`).
- Order imports as react → libraries → shared alias (`@/…`) → parent folders (`../`) → same folder (`./`) → style files (last).

### Errors, security and tests

- Render body text as plain text only; do not use `dangerouslySetInnerHTML` or `innerHTML` (agree on an XSS policy first).
- Do not show an error object's `e.message` directly on screen or in a toast (show user-facing wording instead).
- Do not throw backend failures to an error boundary; the screen renders an error state (error boundaries are for rendering errors).
- For every bug fixed, add a test with that input so it does not break again.

### Forms and accessibility

- Do not block the submit button with `disabled` because required fields are empty (use it only while submitting).
- Mark required field labels as required and set `aria-invalid` on fields with errors.
- When the user leaves with unsaved changes, show both a `beforeunload` warning and a leave confirmation modal.

### CSS files (warnings only, since projects differ)

- Do not use `outline: none` (make the focus ring transparent instead so it still shows in high-contrast mode).
- Give lengths of `0` a unit too (`0px`).
- CSS files with animations respect `@media (prefers-reduced-motion: reduce)`.
