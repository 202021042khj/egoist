---
name: report
description: Writes the commit message, issue title and body, work log note and one-line summary of the day from the same set of facts about the work since the last commit. Use when the user types /egoist:report, presses ▶ Report in the egoist dock, or before Claude runs git commit (egoist sends the commit here). Do not start it on your own otherwise.
argument-hint: "[all|commit|issue|note|today] [extra context]"
---

# report: write up everything you did at once

The first word of `$ARGUMENTS` picks what to write. Default `all`.

| Argument | Writes |
|---|---|
| `all` | commit, issue, note and today's summary |
| `commit` | commit message |
| `issue` | issue title and body (+ merge/pull request title and one-line description) |
| `note` | work log note |
| `today` | one-line summary of the day |

Anything after the first word is context from the user (for example "this commit only covers the feature flag"). It overrides everything else.

## 0. Output language

Everything this skill produces for the user — commit message, issue, note, summary of the day, and your replies — is written in **the user's language**:

1. a language set in the settings (section 1), if any;
2. otherwise the language the user writes in this conversation (the arguments count);
3. if neither tells you (for example the arguments are empty and there is no conversation yet), the language of the repository's recent commit messages (`git log -10 --format=%s`), else English.

The headings and labels in this file (Background, Changes, Checks, …) are English placeholders: write them in the output language too. Keep machine-facing tokens as they are: commit types (`feat`, `fix`, …), trailers such as `Co-Authored-By`, `Closes #<n>`, file paths, commands and code.

## 1. Read settings

Read in this order; a later file overrides the same section of an earlier one. Skip missing files.

1. `~/.claude/report.md`: personal settings (language, tone, where to keep notes and so on)
2. `<repository root>/.claude/report.md`: team or project settings (branch naming, issue template, commit format and so on)

Settings are prose written by a person, in any language. If they are split by headings for common settings, commit, issue, notes and today (for example `## Common` · `## Commit` · `## Issue` · `## Notes` · `## Today`, or the same in another language), apply each section to that output. With no settings, use 'Defaults' below. If the repository's `CLAUDE.md` has commit or branch rules, follow them too (settings files win).

## 2. Gather facts

Build a list of facts before writing anything. Every output comes from this one list so they never disagree.

Run commands **one at a time** and read each result on its own (chaining with `;` or `&&` mixes the output, which makes things easy to miss, and permission checks often block it). Keep the single quotes around `'@{upstream}'` (in PowerShell `@{...}` means something else).

- Branch: `git branch --show-current`
- Branch base: `git rev-parse --abbrev-ref '@{upstream}'`. If that fails (a new branch not pushed yet), use the first of `origin/HEAD`, `origin/main`, `origin/master`, `main`, `master` for which `git rev-parse --verify --quiet <name>` succeeds. If the base is the current branch itself, there is no base.
- Branch commits: with a base, `git log --oneline <base>..HEAD`. With the upstream as base these are unpushed commits; with the default branch as base they are every commit made on this branch. The issue, merge request and note cover this range. The commit message covers only working changes unless the user says otherwise.
- Working changes: `git status --short`, `git diff HEAD --stat`, and `git diff HEAD -- <file>` for files you need. In a repository with no commits, `git diff --cached --stat` and `git status --short`.
- Issue number: extract it from the branch name using the branch rule in the settings (for example `abc_12` → 12). If it cannot be extracted, leave it empty and say so.
- What was decided in this conversation: why things changed, the approach the user chose, what was ruled out, what was and was not verified.
- Rules check: if the repository has `.claude/rules.json`, run the checker from the repository root with `--changed`. Use the repository's `scripts/rules-check.mjs` if it exists, otherwise `${CLAUDE_SKILL_DIR}/../regulate/scripts/rules-check.mjs`. If neither exists, skip it and list it as not verified. Put the one-line result ("M of N automated rules passed", or that no files were covered) under verified. If there are error-level violations, say so before writing anything; if the user still wants the text, list them as remaining violations in the checks of the issue and note.

Split the facts into: **changes** (by file and behavior), **reasons**, **verified** (checks, tests, what the user saw), **not verified**, and **known differences and follow-ups**. Do not invent anything that is not in the diff. Reasons and decisions that exist only in the conversation may be used, but if they disagree with the diff, trust the diff and tell the user about the difference.

## 3. Choose where the note goes (for `all` and `note`)

Decide this before writing. Ask everything you need to ask in one go at this step (use a question tool if one is available).

1. Check which connectors are available. Among this session's tools, ones with `obsidian` in the name are Obsidian and ones with `notion` in the name are Notion. If none are listed directly, search for `obsidian` and `notion` with a tool search (ToolSearch or similar). A connector that only reports that it needs authentication counts as not connected.
2. Then:
   - **Both connected**: ask whether to write to Obsidian or Notion.
   - **Only one connected**: ask only to confirm writing there. If the user says no, use a Markdown file in the project.
   - **Neither**: do not ask; write a Markdown file in the project. Even if the settings give a vault path, do not write files into the vault without the connector (the Obsidian and Notion locations in the settings apply only when using that connector). End the output with one line suggesting the user connect an Obsidian or Notion connector (plugin) so notes collect in one place outside the project.
   - If the settings' notes section fixes the target (`target: obsidian`, `target: notion` or `target: markdown`, in any language) and that target is available, do not ask: the user answered in advance.
3. Location per target:
   - **Obsidian**: follow the vault and note location in the settings. If there is none, show the vault's top-level folders and ask where to put it.
   - **Notion**: follow the parent page (name or link) in the settings. If there is none, search Notion for a page named after the repository, suggest it and ask for confirmation. If nothing is found, ask where to put it.
   - **Markdown**: the folder in the settings, otherwise `<repository>/docs/worklog/<YYYY-MM-DD> <title> (<branch>).md`. Tell the user that this file is inside the repository, so committing it is their call (do not touch `.gitignore`).

## 4. Output

### Commit message

- Follow the format in the settings. Default: first line `<type>: <summary>` (type is feat · fix · refactor · style · docs · test · chore), a blank line, then `- ` items grouped under `[area]` headings.
- If this session has instructions for commit trailers (Co-Authored-By and so on), add them as given.
- **Save the message to a file** under the OS temp folder: `egoist/<repository folder name>-COMMIT_MSG.txt` inside the folder printed by `node -p "require('fs').realpathSync.native(require('os').tmpdir())"` (the real path, not a Windows 8.3 short name such as `USERNA~1`). This keeps the working tree clean; Claude Code blocks writes inside `.git` as sensitive. Then show `git commit -F "<that path>"`, which avoids shell quoting problems. If the file cannot be written, show the message in a code block and say so.
- If the settings name files to leave out of commits, reflect that in the `git add` command you show.

### Issue

- A title line and a body (in a Markdown code block). Follow the template in the settings; the default sections are Background · Changes · Checks.
- The scope is branch commits plus working changes (see 'Branch commits' in step 2).
- In Checks, separate what was actually verified from what still needs verifying (never mark something unverified as verified).
- If the settings have merge request rules (for example `Closes #<n>`), add the merge request title and a one-line description.

### Work log note

- Write it where step 3 decided: with the connector's tools for Obsidian or Notion, with file tools for Markdown.
- If a note for the same branch and day already exists, add a section to it instead of creating a new one. Follow any rules for updating an index (MOC) note. Read an existing note before editing it and change only what is needed.
- The note holds the whole fact list, with more detail than the commit message on the why and the next steps.

### Summary of the day

1. Get the name with `git config user.name`.
2. Run **only** this command: `git log --all --no-merges --since=midnight --author=<name> --oneline` (includes other branches).
3. The number of output lines is today's commit count. If there is even one line, never write that there were no commits. Write one sentence from those commits and this whole conversation, covering every major piece of work today, not just the last one.

## 5. Rules

- Never commit, push, open issues or create merge requests. Give text and commands only (unless the user asks for it in this request).
- Never put secrets (.env values, tokens, passwords, personal email addresses) in any output.
- Output order: issue → commit → note (where it was written) → summary of the day. End with one line listing what was not verified.

## Defaults (no settings)

- Language: see section 0
- Commit: Conventional Commits first line + items by area, wrapped at about 72 characters
- Issue: Background · Changes · Checks (in the output language)
- Note: as in step 3 (a Markdown file in `docs/worklog/` when no connector is available)
- Summary of the day: one sentence
