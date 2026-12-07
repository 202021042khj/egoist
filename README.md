<div align="center">

<img src="assets/readme/logo.png" alt="egoist" width="560">

### The wrap-up chores, done before you ask.

A Claude Code plugin that writes your commit message, issue, work log and day summary from one set of facts,<br>
and turns the rules in your `CLAUDE.md` into checks that run in seconds.

[![test](https://github.com/202021042khj/egoist/actions/workflows/test.yml/badge.svg)](https://github.com/202021042khj/egoist/actions/workflows/test.yml)
[![version](https://img.shields.io/badge/version-0.4.0-7a5cff?labelColor=07060b)](.claude-plugin/plugin.json)
[![Claude Code plugin](https://img.shields.io/badge/Claude_Code-plugin-c6ff00?labelColor=07060b)](https://code.claude.com/docs/en/plugins)
[![license](https://img.shields.io/badge/license-MIT-ecebe6?labelColor=07060b)](LICENSE)

</div>

---

## Install

In Claude Code:

```text
/plugin marketplace add 202021042khj/egoist
/plugin install egoist@egoist
```

Or from a terminal:

```bash
claude plugin marketplace add 202021042khj/egoist
claude plugin install egoist@egoist
```

> [!IMPORTANT]
> Only install egoist from **`202021042khj/egoist`** on GitHub. The GitHub account named `egoist` is unrelated to this plugin.

Update with `claude plugin marketplace update egoist`, then `claude plugin update egoist@egoist`.

<details>
<summary>Other sources (self-hosted GitLab, a local folder)</summary>

- Self-hosted GitLab: `claude plugin marketplace add https://<host>/<group>/egoist.git` (include `https://`; private repositories use your own git credentials)
- Local folder: `claude plugin marketplace add /path/to/egoist`

</details>

## What it does

<table>
<tr>
<td width="50%" valign="top">

### `/egoist:report`

**One set of facts, four write-ups.** Reads the diff, the branch and what you decided in the conversation, then writes:

- the **commit message**, saved to a file for `git commit -F`
- the **issue** title and body (and merge request line)
- the **work log note**, in Obsidian, Notion or Markdown
- a **one-line summary of the day**

`all` · `commit` · `issue` · `note` · `today`

</td>
<td width="50%" valign="top">

### `/egoist:regulate`

**Your `CLAUDE.md`, enforced.** Turns the rules written in prose into checks in `.claude/rules.json`, and verifies the code follows them in seconds.

- rules with a pattern are checked by a dependency-free script
- the rest are checked by Claude
- a baseline lets an old repository adopt rules without fixing everything first
- the dock's auto-check checks the files Claude wrote at the end of each turn

`check` · `sync` · `init` · `hook`

</td>
</tr>
</table>

It never commits, pushes or opens issues on its own. It writes text and commands, in **your** language: the one in your settings, otherwise the one you use in the conversation.

## The dock

<div align="center">
<img src="assets/readme/dock.png" alt="The egoist dock: the Helios mark, the egoist wordmark, the Report and Regulate buttons, the Auto-check switch, and a close button" width="469">
</div>

While egoist is on, a thin dock sits above the prompt in the Claude desktop app, VS Code and mobile (the terminal draws it in type).

| | |
|---|---|
| **▶ Report** | Runs report with `all`: commit message, issue, work log note and today's summary in one press |
| **▶ Regulate** | Runs a full rules check (`/egoist:regulate check`) in one press |
| **◆ Auto-check** | On, every turn in which Claude wrote files ends with a rules check of just those files. Violations show in the transcript and go to Claude with your next prompt, to fix them. Silent when the files pass or the repository has no `.claude/rules.json` |
| **×** | Turns egoist off and takes the dock away; `/egoist` brings it back |

Auto-check on is a filled ◆ and a bold name, off a hollow ◇ and a dim name. In a narrow window the dock drops the mark and shortens the names (Rep · Reg · Auto), and wraps when still too narrow. The switch is saved across sessions.

Report and regulate are always on while egoist is on. When Claude runs `git commit`, egoist sends it to `/egoist:report commit` first, so every commit message follows your report settings.

> [!NOTE]
> The dock needs a Claude Code version that loads plugin hooks modules (`hooks/register.tsx`). On older versions the two commands still work, without the dock.

## What egoist does on its own

egoist's hooks module acts only in these places, and only while egoist is on. Turning egoist off (× or `/egoist`) stops all of them, and both commands then refuse with a one-line note.

| When | What egoist does | Why |
|---|---|---|
| Claude is about to run `git commit` | Stops that one command and asks Claude to write the message with `/egoist:report commit` first, then commit with `git commit -F <message file>`. Commits that already use that file, and `git commit --amend --no-edit`, go through untouched | So every commit message follows your report settings |
| You press **▶ Report** | Sends one prompt in your place: *Run the egoist:report skill with "all": the commit message, issue, work log note and today's summary.* | The button is the request; nothing is sent without the press |
| You press **▶ Regulate** | Sends one prompt in your place: *Run the egoist:regulate skill with "check": a full rules check of this repository.* | The button is the request; nothing is sent without the press |
| Claude edits or writes a file (Edit, Write, NotebookEdit) | Notes the file's path, in memory, for this session | So auto-check knows what to check |
| A turn ends in which Claude wrote files, with auto-check on | Runs the bundled checker (`node rules-check.mjs --files <those files> --json`) on your machine. Violations become a transcript line and context for Claude with your next prompt | Auto-check is your choice; it reads only the files Claude wrote |
| A session starts | Registers `/egoist`, reads the saved switches, and reads the dock's images from `assets/` | |

It never approves tool calls, never changes Claude Code's permission settings, and never runs on its own timer. It makes no network requests; see [PRIVACY.md](PRIVACY.md).

## Settings for report

It works without settings. To match your formats, copy [`templates/report.example.md`](templates/report.example.md) and edit it. Settings are plain prose in any language.

| File | For |
|---|---|
| `~/.claude/report.md` | You: language, tone, where notes go |
| `<repository>/.claude/report.md` | The team: branch naming, issue template, commit format. Commit it so the team shares it |

For the same section (Commit and so on), the repository settings override the personal ones.

Where the work log note goes depends on the connectors you have:

| Connected | Behavior |
|---|---|
| Obsidian and Notion | Asks which one to use |
| Only one | Asks to confirm writing there |
| Neither | Writes Markdown to `<repository>/docs/worklog/` and suggests connecting one |

Set `target: obsidian` (or `notion`, `markdown`) in the notes section of your settings to skip the question.

## regulate: the rules file

`<repository>/.claude/rules.json`. The first time, `/egoist:regulate init` builds it by reading `CLAUDE.md`. A repository with no rules in `CLAUDE.md` gets rule candidates drawn from habits its code already mostly follows; the ones you pick go into `CLAUDE.md` first, then become checks. The format is described under 'Writing rules' in [`skills/regulate/SKILL.md`](skills/regulate/SKILL.md).

```json
{
  "docs": ["CLAUDE.md"],
  "rules": [
    {
      "id": "no-hook-in-component",
      "title": "Do not define hooks in component files (.tsx)",
      "doc": "Do not define hooks in component (`.tsx`) files",
      "files": ["src/**/*.tsx"],
      "forbid": ["^[ \\t]*(?:export[ \\t]+)?const[ \\t]+use[A-Z]\\w*[ \\t]*="]
    },
    { "id": "review-naming", "title": "Section components use the …Section suffix", "doc": "use the `…Section` suffix" }
  ]
}
```

- Rules with a check (`forbid`, `require`, `forbidFile`, `maxLines`) are verified by the checker; rules without one are verified by Claude.
- `doc` is the source sentence in the docs. If it disappears from the docs the checker warns, catching docs and checks that drifted apart. Rules can be written in any language; `doc` must match the docs verbatim.
- One-line exception: `rules-ignore <id>` at the end of the line, or `rules-ignore-next-line <id>` on the line above. Whole file: `rules-ignore-file <id>`.

<details>
<summary><b>Starting from the common bundle</b> (32 React + TypeScript rules)</summary>

New projects can start from `templates/rules.common.json` (32 common React + TypeScript rules = 19 automated + 13 manual, independent of styling approach and of Vite or Next).

1. Copy `templates/rules.common.json` to the repository's `.claude/rules.json`
2. Append `templates/rules.common.md` to the repository's `CLAUDE.md` (it holds the rules' source sentences; without it you get doc warnings)
3. Remove rules that do not fit, and add the project's own rules with `/egoist:regulate sync`

`/egoist:regulate init` walks you through this. In repositories with different habits (shadcn-style kebab-case file names, `export default function`), `component-file-pascal`, `no-function-declaration` and `export-default-after-const` fire a lot. Decide whether to accept them, lower them to `level: "warn"`, or remove them. The bundle is offered only to React + TypeScript repositories.

</details>

<details>
<summary><b>Adopting rules in a repository that grew without them</b></summary>

A first check there can report hundreds of violations. Record them as a baseline instead of fixing them all first:

```bash
node skills/regulate/scripts/rules-check.mjs --baseline
```

This writes every current violation to `.claude/rules-baseline.json`; later runs hide those and report only new ones. A recorded line is matched by rule, file and line text, not line number, so edits elsewhere in the file do not bring it back. Commit the baseline with the rules file, and run `--baseline` again after fixing old violations to drop them.

</details>

<details>
<summary><b>Using the checker on its own</b> (pre-push, CI)</summary>

The checker is a single dependency-free file (`skills/regulate/scripts/rules-check.mjs`, Node 18+). Copy it into a repository to run it on pre-push or in CI.

```bash
node scripts/rules-check.mjs --changed
```

| Option | Meaning |
|---|---|
| (none) | every file (`/egoist:regulate check` is a full check too) |
| `--changed` | unpushed commits + working changes + new files |
| `--changed main` | files changed since branching from `main` (without an upstream, `--changed` also falls back to origin's default branch, main or master) |
| `--files <path>...` | only the files named (from the repository root, or absolute); the dock's auto-check uses this |
| `--rule <id>` | a single rule |
| `--list` | list rules (✓ automated · `·` manual) |
| `--json` | machine-readable output |
| `--config <path>` | rules file location (default `.claude/rules.json`) |
| `--baseline` | record every current violation in `rules-baseline.json` next to the rules file; later runs report only new ones (full check only) |

Exit codes: 0 pass (even with warnings) · 1 error-level violations · 2 rules file problem.

The first line reports how many files are covered by automated rules. 0 means nothing matched, so nothing was checked. A BOM at the start of the rules file or a source file is ignored, files over 2MB are skipped and listed, and a file reached twice through a linked (symlink or junction) folder is checked once.

</details>

## Development

```bash
node --test tests/rules-check.test.mjs
claude plugin validate .
claude plugin test .
```

Every push to `main` or `dev` and every pull request runs the same checks in [GitHub Actions](.github/workflows/test.yml): the rules checker on Linux, macOS and Windows, then plugin validation and the hooks module tests.

---

<div align="center">
<img src="assets/readme/helios.png" alt="" width="64"><br>
<sub>MIT · <a href="PRIVACY.md">Privacy</a> · <a href="https://github.com/202021042khj/egoist/issues">Issues</a></sub>
</div>
