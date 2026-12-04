---
name: regulate
description: Checks whether code follows the rules written in CLAUDE.md, using the project rules file (.claude/rules.json), and turns newly written CLAUDE.md rules into checks. Use when the user asks for a rule, convention or structure check, or when finishing work that touched several files in a repository that has .claude/rules.json.
argument-hint: "[check|sync|init|hook] [--changed [ref]] [--rule <id>]"
---

# regulate: turn CLAUDE.md rules into automated checks

The checker is the single file `${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs` (Node 18+, no dependencies). The rules file is the repository's `.claude/rules.json`.

The first word of `$ARGUMENTS` picks the command: `check` (default) · `sync` · `init` · `hook`.

## Language

Talk to the user in the language they use in this conversation. The checker prints English; translate its summary into the user's language when you report. When you write rule `title` and `message` fields, use the language the project's `CLAUDE.md` is written in. A `doc` field is always copied verbatim from the docs, never translated.

## check: run the checks

1. Run from the repository root. The scope comes **only from the arguments** (do not decide it from whether there are working changes):
   - Called without `--changed`, as in `/egoist:regulate` or `/egoist:regulate check`: **full check**, `node "${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs"`
   - Arguments contain `--changed` (optionally followed by a ref): pass it through, `node "${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs" --changed [ref]`
   - Use `--changed` on your own only when the user did not call this skill and you are checking your own work before finishing.
   - Pass `--rule <id>` through if present.
   Exit codes: 0 pass · 1 violations · 2 rules file or runtime problem. If the first line says 0 files are covered by automated rules, report that nothing was checked, not that everything passed.
   If it says `Rules file not found`, this is not a failure: the repository has no rules yet. Say so in one line and offer `init` (below) instead of reporting an error.
   If a baseline line appears (`N known violations hidden`), the reported violations are only the new ones; mention the hidden count in one line. If it says some were fixed since, suggest running `--baseline` again to drop them.
   `--changed` looks at commits since the upstream (or, without one, since branching from origin's default branch, main or master) plus working changes and new files. If no base can be found it stops with exit 2 instead of silently narrowing the scope.
2. Report briefly: "M of N automated rules passed", and each violation as `file:line` grouped by rule. If any rule's doc sentence is missing from the docs, suggest `sync`.
3. **Manual rules** (rules with no check, marked `·` in `--list`) are invisible to the checker. This is the only part that needs judgment.
   - After a `--changed` check: read only the changed files that manual rules cover and check those rules.
   - After a full check: sample a few files matching each rule's `files`. If the repository is too large to read, ask the user which scope to cover.
4. Fix code only when the user asks. If a violation is a false positive, propose fixing the rule's regex or `exclude` rather than the code.

## sync: turn newly written rules into checks

1. Read the documents listed in the rules file's `docs` (default `CLAUDE.md`). If a document points to another CLAUDE.md (for example rules for a subfolder), suggest adding it to `docs`.
2. Extract sentences that state what code must or must not do, where things go, or what to use ("do X", "never Y", "only use Z", "put W in V"), in whatever language the docs use. Explanations, background and history are not rules.
3. Match each sentence against the rules file:
   - Existing rule: leave it.
   - Rule whose doc sentence disappeared (the checker warns): decide whether the docs changed or the rule should go, and update accordingly.
   - New rule: add an entry following 'Writing rules' below. Add a check when a regex catches it reliably; otherwise add it without a check (manual). **A manual rule beats a forced regex.**
4. Always run a new check with `--rule <id>`. Open each violation and confirm it is real. Fix false positives with the regex, `exclude` or an ignore comment. Do not keep a rule that still has false positives.
5. Finish with the list of rules added, changed and removed, and a `--list` summary.

## init: when there is no rules file

1. Offer the common bundle first, **only if the repository is React + TypeScript** (`react` and `typescript` in `package.json`, `.tsx` files): the plugin's `${CLAUDE_SKILL_DIR}/../../templates/rules.common.json` and its companion `rules.common.md`. For any other stack skip it and go to step 2. If the user accepts, copy the json to `.claude/rules.json` (warn first that Claude Code asks for permission before writing under `.claude/`), and append the md **whole, without editing or picking parts** to the end of `CLAUDE.md` (it holds the rules' doc sentences, so anything left out triggers doc warnings). Then run the checker once to confirm there are no doc warnings. Remove rules that do not fit together with the user, from both the json and the md.
2. Then add the repository's own `CLAUDE.md` rules the same way as `sync`. Start with 10–30 reliable checks and keep the rest as manual rules.
3. **No `CLAUDE.md`, or one with no rules in it**: propose rules from the code itself. Every rule needs a `doc` sentence in the docs, so the docs come first.
   - Sample the code (folder layout, a few files per folder, `package.json`, lint and format config) and find habits the code **already mostly follows**: where things go, naming, what is imported from where, what is never used. A habit followed by most files but not all is a good rule; one followed by about half is not a rule yet.
   - Skip anything a linter or formatter already enforces in this repository.
   - Show 5–15 candidates as one-line sentences, each with how many files follow it and how many do not. Write nothing until the user picks.
   - Append the picked sentences to `CLAUDE.md` under a heading such as `## Code rules` (create the file if missing, in the user's language), then add them to the rules file the same way as `sync`.
4. **Existing violations**: if the first full check reports many violations (as in a repository that grew without rules), do not make the user fix them all first. Offer a baseline: `node "${CLAUDE_SKILL_DIR}/scripts/rules-check.mjs" --baseline` records every current violation in `.claude/rules-baseline.json` (next to the rules file), and later runs report only new ones. Matches ignore line numbers, so editing elsewhere in a file does not re-flag recorded lines. Tell the user to commit the baseline with the rules file, and that fixed entries are dropped by running `--baseline` again.

## hook: run on pre-push (only when the user asks)

The checker is one file, so it can live in the repository: copy it to `scripts/rules-check.mjs` and add `node scripts/rules-check.mjs --changed` to the repository's pre-push hook (or `npm run check`). If the repository already has a hook setup (`.githooks`, husky and so on), follow it. This changes a shared repository, so say what will change first.

## Writing rules (.claude/rules.json)

```json
{
  "docs": ["CLAUDE.md"],
  "rules": [
    {
      "id": "no-hook-in-component",
      "title": "Do not define hooks in component files (.tsx)",
      "doc": "Do not define hooks in component (`.tsx`) files",
      "level": "error",
      "files": ["src/**/*.tsx"],
      "exclude": ["src/**/use*.tsx"],
      "forbid": "^[ \\t]*(?:export[ \\t]+)?const[ \\t]+use[A-Z]\\w*[ \\t]*=",
      "message": "Move the hook to a use*.ts file in the same folder"
    }
  ]
}
```

- `id`: letters, digits, `-`, `_`, `.`. Used in reports and ignore comments.
- `title`: one human-readable line. `message`: one line on how to fix it (optional).
- `doc`: part of the source sentence **copied verbatim** from the docs (whitespace, backticks and `*` are ignored when comparing). If the sentence disappears from the docs the checker warns, catching docs and checks that drifted apart. Pick a short part that rarely changes.
- `level`: `error` (default, exit code 1) · `warn` (report only).
- `files` · `exclude`: globs. `**` spans folders, `*` stays within one, `{a,b}`, and a pattern without a slash matches the file name only.
- Kind of check (one at most; none makes it a manual rule):
  - `forbid`: a regex (or list). Any match is a violation. It runs over the whole file with `gm`, so use `^` for line starts. Use `[ \t]` instead of `\s` so it does not cross lines.
  - `require`: a regex (or list). Missing from the file is a violation.
  - `forbidFile: true`: any file matching `files` is a violation (for example `src/pages/**`).
  - `maxLines`: maximum number of lines.
  - `flags`: extra regex flags (`i`, `s`, `u`).
- One-off exceptions: a `rules-ignore <id>` comment at the end of the line, or `rules-ignore-next-line <id>` on the line above (`rules-ignore <id>` also works on a comment-only line above). Whole file: `rules-ignore-file <id>` on any line. Separate several ids with commas, and ask for the reason in the same comment.
- Do not use `!` or `[ ]` in globs (use `exclude` to leave files out). A leading slash (`/src/**`) and a trailing slash (`src/pages/`, the whole folder) work.
- Rules a regex cannot express (for example import boundaries that depend on where the importing file lives) stay manual when a dedicated tool such as ESLint already enforces them; note "enforced by ESLint" in the `title`.
