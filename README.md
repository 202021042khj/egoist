# egoist

A Claude Code plugin for two chores you repeat whenever you wrap up work.

| Command | What it does |
|---|---|
| `/egoist:report [all\|commit\|issue\|note\|today]` | Writes the commit message, issue title and body, work log note and one-line summary of the day **from the same facts** about the work since the last commit |
| `/egoist:regulate [check\|sync\|init\|hook]` | Turns the rules written in `CLAUDE.md` into checks in `.claude/rules.json` and verifies the code follows them in seconds |

| `/egoist` | Turns egoist on or off; while on, a thin dock (report button, regulate and auto-check switches) shows above the prompt |

It never commits, pushes or opens issues. It only writes text and commands.

Everything it writes for you (commit messages, issues, notes, summaries) comes out in your language: the language set in your settings, otherwise the language you use in the conversation.

## Install

```powershell
claude plugin marketplace add <repository URL or folder path>
claude plugin install egoist@egoist
```

- GitHub: `claude plugin marketplace add <owner>/egoist`
- Self-hosted GitLab: `claude plugin marketplace add https://<host>/<group>/egoist.git` (include `https://`; private repositories use your own git credentials)
- Local folder: `claude plugin marketplace add C:\path\to\egoist`
- Update: `claude plugin marketplace update egoist`, then `claude plugin update egoist@egoist`

## The egoist dock

While egoist is on, a thin dock sits just above the prompt: the Helios mark and the egoist wordmark, the **▶ Report** button, then the switches, which show a filled ◆ and a bold name when on, a hollow ◇ and a dim name when off. Press × (or run `/egoist`) to turn egoist off, which also takes the dock away; run `/egoist` again to turn it back on. In a narrow window the dock drops the mark and divider and shortens the names (Rep · Reg · Auto), and wraps onto a second row when still too narrow. The switches are saved across sessions, and the status line shows `egoist: regulate on`.

Report is always on while egoist is on. **▶ Report** runs it with `all`: the commit message, issue, work log note and today's summary in one go. And when Claude runs `git commit`, egoist sends it to `/egoist:report commit` first, so the message always follows your report settings; it then commits with `git commit -F <message file>`.

| Switch | Off means |
|---|---|
| egoist (× or `/egoist`) | The whole plugin is off: both commands say so, and the dock goes away; the other switches are kept for when you turn it back on |
| regulate | `/egoist:regulate` does nothing and says it is off; report skips its rules check |
| auto-check | Claude cannot start regulate on its own; you can still type `/egoist:regulate` |

The switches need a Claude Code version that loads plugin hooks modules (`hooks/register.tsx`). On older versions the two commands still work, without the switches.

## What egoist does on its own

egoist's hooks module (`hooks/register.tsx`) acts in these places, and only while egoist is on. Turning egoist off (× or `/egoist`) stops all of them.

| When | What egoist does | Why |
|---|---|---|
| Claude is about to run `git commit` | Stops that one command and asks Claude to write the message with `/egoist:report commit` first, then commit with `git commit -F <message file>`. Commits that already use that file, and `git commit --amend --no-edit`, go through untouched | So every commit message follows your report settings |
| You press **▶ Report** | Sends one prompt in your place asking Claude to run report with `all` | The button is the request; nothing is sent without the press |
| Claude starts `/egoist:regulate` by itself | Lets it through only while regulate and auto-check are on | Auto-check is your choice |
| `/egoist:report` or `/egoist:regulate` runs | Refuses with a one-line note while that part is turned off | Switches mean what they say |
| A session starts | Registers `/egoist` and reads the saved switches | |

It never approves tool calls, never changes Claude Code's permission settings, and never runs on its own timer. It makes no network requests; see [PRIVACY.md](PRIVACY.md).

## report settings

It works without settings. To match your formats, copy `templates/report.example.md` and edit it. Settings are plain prose in any language.

- `~/.claude/report.md`: personal settings (language, tone, where notes go)
- `<repository>/.claude/report.md`: team settings (branch naming, issue template, commit format). Commit it so the team shares it.

For the same section (Commit and so on), the repository settings override the personal ones. The commit message is saved to `egoist/<repository>-COMMIT_MSG.txt` in the OS temp folder, and the `git commit -F` command is shown.

Where the work log note goes depends on the connectors you have.

| Connected | Behavior |
|---|---|
| Obsidian and Notion | Asks which one to use |
| Only one | Asks to confirm writing there |
| Neither | Writes Markdown to `<repository>/docs/worklog/` and suggests connecting one |

Set `target: obsidian` (or `notion`, `markdown`) in the notes section of your settings to skip the question.

## regulate: the rules file

`<repository>/.claude/rules.json`. The first time, `/egoist:regulate init` builds it by reading `CLAUDE.md`. A repository with no `CLAUDE.md` (or no rules in it) gets rule candidates drawn from habits its code already mostly follows; the ones you pick go into `CLAUDE.md` first, then become checks. The format is described under 'Writing rules' in `skills/regulate/SKILL.md`.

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

### Starting from the common bundle

New projects can start from `templates/rules.common.json` (32 common React + TypeScript rules = 19 automated + 13 manual, independent of styling approach and of Vite or Next).

1. Copy `templates/rules.common.json` to the repository's `.claude/rules.json`
2. Append `templates/rules.common.md` to the repository's `CLAUDE.md` (it holds the rules' source sentences; without it you get doc warnings)
3. Remove rules that do not fit, and add the project's own rules with `/egoist:regulate sync`

`/egoist:regulate init` walks you through this. In repositories with different habits (shadcn-style kebab-case file names, `export default function`), `component-file-pascal`, `no-function-declaration` and `export-default-after-const` fire a lot. Decide whether to accept them, lower them to `level: "warn"`, or remove them. The bundle is offered only to React + TypeScript repositories.

### Adopting rules in a repository that grew without them

A first check there can report hundreds of violations. Record them as a baseline instead of fixing them all first:

```powershell
node skills/regulate/scripts/rules-check.mjs --baseline
```

This writes every current violation to `.claude/rules-baseline.json`; later runs hide those and report only new ones. A recorded line is matched by rule, file and line text, not line number, so edits elsewhere in the file do not bring it back. Commit the baseline with the rules file, and run `--baseline` again after fixing old violations to drop them.

### Using the checker on its own

The checker is a single dependency-free file (`skills/regulate/scripts/rules-check.mjs`, Node 18+). Copy it into a repository to run it on pre-push or in CI.

```powershell
node scripts/rules-check.mjs --changed
```

| Option | Meaning |
|---|---|
| (none) | every file (`/egoist:regulate check` is a full check too) |
| `--changed` | unpushed commits + working changes + new files |
| `--changed main` | files changed since branching from `main` (without an upstream, `--changed` also falls back to origin's default branch, main or master) |
| `--rule <id>` | a single rule |
| `--list` | list rules (✓ automated · `·` manual) |
| `--json` | machine-readable output |
| `--config <path>` | rules file location (default `.claude/rules.json`) |
| `--baseline` | record every current violation in `rules-baseline.json` next to the rules file; later runs report only new ones (full check only) |

Exit codes: 0 pass (even with warnings) · 1 error-level violations · 2 rules file problem.

The first line reports how many files are covered by automated rules. 0 means nothing matched, so nothing was checked. A BOM at the start of the rules file or a source file is ignored, files over 2MB are skipped and listed, and a file reached twice through a linked (symlink or junction) folder is checked once.

## Development

```powershell
node --test tests/rules-check.test.mjs
claude plugin test .
claude plugin validate .
```
