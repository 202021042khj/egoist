# report settings example

<!--
Two places, the later overriding the same section of the earlier:
  ~/.claude/report.md            personal settings (language, tone, where notes go)
  <repository>/.claude/report.md  team settings (branch, issue, commit format) — commit it so the team shares it
Sections: Common · Commit · Issue · Notes · Today. Write them like instructions to a person, in any language.
-->

## Common

- Write in English. Keep sentences short.
- Branch names are `<owner>_<issue number>` (for example `abc_12`). The issue number is the digits after the underscore.

## Commit

- First line `<type>: <summary>`, where type is feat · fix · refactor · style · docs · test · chore.
- Body: `- ` items grouped under `[area]` headings. Example areas: runtime · data · deploy · tooling · cleanup.
- Do not use double quotes.
- Leave out of commits: `.env.development`

## Issue

- Title: `[area] one-line summary` (areas: common · customer · admin)
- Body sections: `## Background` · `## Changes` · `## Checks` (checkboxes)
- Merge request description: `Closes #<issue number>`

## Notes

<!--
/egoist:report picks where to write from the connected connectors: asks if both Obsidian and Notion are connected, confirms if only one is, and writes Markdown to <repository>/docs/worklog/ if neither is.
Add a 'target' line to skip the question (one of obsidian · notion · markdown). Keep only the location lines for the target you use.
-->
- target: obsidian
- Vault: `D:\notes\my-vault`
- Note location: `Projects/<repository folder name>/Log/` as `<title> (<branch>).md`
- When a note is created, add a link line to the index in `Projects/<repository folder name>/00 Overview.md`.
- Notion parent page: `Dev log` (when target is notion)
- Markdown folder: `docs/worklog/` (when target is markdown)

## Today

- One sentence: what was done, then what was tidied up.
