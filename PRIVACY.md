# egoist privacy policy

egoist runs entirely on your computer, inside Claude Code. It has no server, collects nothing, and sends nothing anywhere.

## What it reads

- Your repository's git state (`git status`, `git diff`, `git log`, `git config user.name`) to write the commit message, issue, note and summary of the day.
- `CLAUDE.md`, `.claude/rules.json` and the files the rules check covers, to run `/egoist:regulate`, and the files Claude wrote in a turn, for the dock's auto-check.
- Its own settings: `~/.claude/report.md` and `<repository>/.claude/report.md`.
- Its own images in the plugin folder (`assets/`), to draw the dock.

## What it writes

- The commit message, to `egoist/<repository>-COMMIT_MSG.txt` in your OS temp folder.
- The work log note, where you choose: a Markdown file in your repository, or your Obsidian vault or Notion workspace through the connector you set up in Claude. egoist never talks to Obsidian or Notion itself.
- The rules check baseline, to `.claude/rules-baseline.json`, only when you run it with `--baseline`.
- Its switches (egoist, auto-check), saved by Claude Code on your computer so they stay across sessions.

- While a session runs, in memory only: the paths of files Claude wrote since the last auto-check, and what that check found.

## What it sends

Nothing. egoist makes no network requests. The text it writes is shown to you in Claude Code, which handles your conversation under Anthropic's own terms.

## Contact

Questions or concerns: open an issue at https://github.com/202021042khj/egoist/issues
