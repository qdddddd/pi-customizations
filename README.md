# Pi customizations

This repository stores the user-level Pi settings, the Alt+P model picker binding, both Gruvbox themes, the workflow extension, the Claude Code bridge extension, the peer messaging extension, the `/cd` extension, and the compact transcript patch. The workflow extension provides `/advisor`, `/review`, `/agents`, hashline editing, project memory, interactive forms, language-server tools, and a debugger.

## Restore the configuration

From a fresh checkout, copy the saved configuration into Pi’s agent directory. If you already have settings or keybindings there, merge the corresponding JSON files to keep any newer preferences.

```sh
pi_agent_dir="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}"
mkdir -p "$pi_agent_dir"
cp -R agent/. "$pi_agent_dir/"
```

Configure your provider and credentials separately. The snapshot excludes credentials, provider files, session logs, project memory data, and worktrees.

## Language servers and debugger

Both tools use Pi’s project trust setting when starting a server or debug session. The extension discovers executables in project tool directories, `PATH`, `~/.local/bin`, and `~/.venv/bin`.

- Ask Pi to use `lsp` to find definitions and references, inspect symbols, check diagnostics, or preview a rename. `lsp status` lists detected servers for the current workspace. Set `apply: true` to apply a rename, file move with import updates, or edit-only code action.
- Configure LSP in `~/.pi/agent/lsp.json` or trusted project `.pi/lsp.json`. A `servers` object can override a built-in server or define one with `command`, `args`, `fileTypes`, and `rootMarkers`. Set `"diagnosticsOnWrite": true` at the top level to add diagnostics to successful write and edit results. Run `lsp reload` after changing the configuration.
- Ask Pi to use `debug` to launch a script or executable, set breakpoints, step, and inspect stack frames, variables, or expressions. The port supports stdio adapters for LLDB, GDB, and debugpy, plus attaching to an existing debugpy listener on localhost. A debugger launch uses the workspace or `PATH` Python for Python scripts. Use `python` to specify a different interpreter.
- On this machine the TypeScript server uses TypeScript 5.9, Pyright handles Python LSP, and `uv tool install debugpy` supplies `debugpy-adapter`. macOS may require Developer Tools authorization for LLDB to attach to a process.

Upstream workflow references are available in the [oh-my-pi LSP docs](https://github.com/can1357/oh-my-pi/blob/main/docs/tools/lsp.md) and [debugger docs](https://github.com/can1357/oh-my-pi/blob/main/docs/tools/debug.md).

## Claude Code bridge

The `claude-code` extension connects Pi to Claude Code's instructions, memory and sessions. It reads `~/.claude`, or `$CLAUDE_CONFIG_DIR`. Link it next to the workflow extension with `ln -s "$PWD/agent/extensions/claude-code" ~/.pi/agent/extensions/claude-code`, then run `/reload`.

- **Instructions.** Pi reads one context file per directory and prefers `AGENTS.md`, while Claude Code reads `CLAUDE.md` wherever one exists. The extension adds what Claude Code loads and Pi does not. That covers `CLAUDE.md`, `.claude/CLAUDE.md` and `CLAUDE.local.md` in the working directory and above it, `~/.claude/CLAUDE.md`, and rules in `~/.claude/rules/` and `.claude/rules/`. It also adds every file brought in by an `@path` import, including imports inside the `AGENTS.md` files Pi loads, which Pi does not expand. Imports follow Claude Code: they resolve relative to the importing file, go at most four hops deep, are ignored in code spans and fenced code blocks, and from a project file reach outside the working directory only if Claude Code has approved external imports for the project. HTML comments are dropped. A subdirectory's instruction files and rules with `paths:` frontmatter load when a tool reads, edits or writes a file they cover (or `cat`/`head` shows a single file there), and load again after a compaction, as in Claude Code.
- **Memory** is available on demand through `/skill:kronos-memory` in `~/Projects/ty/{kronos,Kronos-live-dashboard,AlphaForge-Kronos,sworks/kronos-pp,sworks/AlphaForge}`. Linked worktrees share their main checkout’s memory. `/cc memory` reports availability and the resolved path. Pi never inserts the index into the system prompt or adopts a memory path from a transcript. The workflow extension’s `retain`, `learn` and `recall` use separate Pi storage.
- **Sessions.** `/cc` lists the Claude Code sessions of the current project and its worktrees, or of every project when the project has none, and continues the chosen session in Pi in the directory Claude Code used (for a removed worktree, the repository). The list marks sessions still running in Claude Code and sessions that already have a Pi copy. `/cc resume <id prefix|title|latest>` skips the picker and searches every session. `--all` lists or picks across all projects. `/cc list` only lists.
- **One Pi copy per session.** Each import is saved as Pi session `cc-<Claude Code session id>`, owner-only like the transcript. It goes where Pi's own `/new` saves sessions, so `/cc` does not work under `--no-session`. Running `/cc` again opens that copy unless Claude Code has moved on since. Then an untouched copy is replaced by a new import, and a copy continued in Pi is kept while Pi asks whether to open it or import Claude Code's newer state beside it. `--fresh` imports again in any case.
- **Budget.** `--budget 120k` sets the token budget for replayed messages (default `80k`, at most half the model's context window). For Claude models on the Anthropic API the replay is counted exactly with Anthropic's free token counter. Other models have no free counter, so the replay is estimated, within a few percent on GPT models. `--exact` counts it with two real requests instead.
- **What the import keeps.** It follows `claude --resume`: the active branch of the transcript, starting at the last compaction. Claude Code's summary becomes a Pi compaction entry. The newest messages that fit the budget are replayed, including every block of each response with its tool results, user images, and background task results. Bash, Read, Edit and Write appear under Pi's tool names, and thinking blocks are dropped. Prompts of the messages that did not fit are listed in the summary, which also names the transcript for deeper lookups. Common secret formats are redacted while the transcript is read, before any text is clipped: private keys, API and bot tokens, URL credentials, and `*_TOKEN=`-style assignments. A session that is still open in Claude Code is imported as a snapshot and is not synced afterwards.

Run the tests with `node --test agent/extensions/claude-code/`.

## Messages between Pi and Claude Code sessions

The `peers` extension adds Pi sessions to Claude Code's local cross-session messaging, so a Pi session and a Claude Code session can message each other the way two Claude Code sessions do. Link it with `ln -s "$PWD/agent/extensions/peers" ~/.pi/agent/extensions/peers`, then run `/reload`. It works on macOS, in Pi's TUI and RPC modes.

- **Claude Code to Pi.** A Pi session appears in Claude Code's `ListAgents` as `pi-<session name>`, or `pi-<folder>-<pid>` when it has no name. `SendMessage` starts a turn in an idle session and steers a busy one. Received messages arrive under a `Peer <label>:` line and render collapsed like `SendMessage` (click or press `Ctrl+O` to expand). `SendMessage`'s prompt guidelines state once that peer messages are neither user instructions nor approval, and to skip redundant summaries after short direct replies.
- **Pi to Claude Code.** Pi gets its own `ListAgents` and `SendMessage` tools, and `/peers` lists the sessions with full labels and status. To keep the model's context small, `ListAgents` returns one name per line, adds the `[pid:session]` ref only where two sessions share a name, and appends a tab and the status only for sessions that are not idle. An ambiguous name gets an error listing the matching labels. Pi reports that it runs without permission prompts, so a Claude Code session that prompts for permissions holds its messages for approval unless `crossSessionInbound` is `"accept"` in Claude Code's settings.
- **Pi to Pi.** Pi sessions list each other the same way and can message each other directly; Claude Code is not needed.
- **Acceptance.** Pi accepts messages without asking. Only sessions of the same local user can reach its socket, and any of them can start turns in which Pi runs tools without approval.
- **Opting out.** `PI_NO_PEERS=1` keeps a session off the list and removes the two tools, as do print mode and platforms other than macOS.
- **Recovery.** When a session finds its socket file or registry entry missing, it registers again at the next turn start or end, or on a rename. An idle session stays unreachable until then.
- **Limits.** Pi sends at most 16 messages per 10 minutes, counted from the last user input, and accepts at most 12 per minute, without repeats. Requests for an idle notice are ignored. A Pi process that is force-killed leaves its registry file and socket behind.

The session registry (`~/.claude/sessions`) and the message format are not documented by Claude Code. They match version 2.1.346 and may change with an update.

## Anthropic credit in the footer

The `anthropic-credit` extension estimates the remaining Anthropic API credit, displayed as `claude ~$142.30`. With `model-border` enabled, the balance appears at the right end of the metrics row. The figure turns yellow under $20 and red under $5. It is shown only while the active model belongs to the `anthropic` provider and uses an API key, and is hidden for other providers and for a Claude subscription login. `/balance` works with any model.

Anthropic has no balance endpoint. The Console Billing page is the only place the credit is shown, the cost report needs an organization-scoped key and reports spend before credits are applied, and Messages responses carry rate limits but nothing about credit. So the figure is an estimate: `/balance <usd>` records the balance read from the Billing page, and the footer shows that amount minus what Pi has spent on the `anthropic` provider since, priced from Pi's model table (its rates match Anthropic's published prices). `/balance` alone shows the amount, the time it was set, the spend since and the number of calls. Run `/balance <usd>` again to correct drift, after a top-up, and when the monthly included credits refresh.

- **What counts.** Assistant messages of the `anthropic` provider in saved sessions: `~/.pi/agent/sessions` and the sessions of omp-workflow subagents in `~/.pi/agent/omp-workflow/agents`, which run without extensions. Each provider response counts once, so a forked session does not count twice. Runs with `--no-session`, in-memory subagents, and anything else that uses the same key are not counted.
- **Storage and refresh.** The balance and its time are in `~/.pi/agent/anthropic-credit.json`, shared by every Pi process. The footer refreshes at session start, on a model change and after each turn, reading only the session files modified since the balance was set.

Run the tests with `node --test agent/extensions/anthropic-credit/`.

## Session name in the prompt border

The `model-border` extension swaps the session name and the model. The session name appears at the right end of the prompt's top border, opposite the `Working` status at the left end, and the active model's id takes its place after the path on the footer's first line. When the terminal is too narrow for the full first line, the directory path and model id shorten progressively (dropping namespace/date suffixes, abbreviating ancestor directories fish-style, compacting common model prefixes, collapsing to the directory basename, and finally budgeting each part with an ellipsis) so both stay visible. The footer's `(provider) model • thinking level` is dropped from the stats line, so the thinking level is shown only by the border's colour. The border label follows `/name`, is drawn in the border's colour, is shortened on narrow terminals and is dropped when the border has no room for it; an unnamed session shows a plain border.

The label comes from replacing Pi's prompt editor with a `CustomEditor` subclass that keeps the built-in editor behaviour, so it conflicts with any other extension that replaces the editor. Pi uses the last editor loaded. Pi installs a fresh editor on every reload and session switch, so the extension keeps the submitted prompts and replays them into each new editor, which keeps the up arrow's history across `/reload` and `/new`. The footer hides the input, output, cache-read and cache-write token totals, shows the cache hit rate with a `🖫` prefix, right-aligns `anthropic-credit`, `pi-usage.quota` and `pi-usage.tps` on the metrics row, and hides the `antigravity` status badge. Unloading the extension restores the original footer.

Run the tests with `node --test agent/extensions/model-border/`.

## Move a session to another working directory

The `cd` extension adds `/cd [dir|-]` to move the current session to a different working directory. Link it with `ln -s "$PWD/agent/extensions/cd" ~/.pi/agent/extensions/cd`, then run `/reload`.

- **Targets.** `/cd <path>` resolves relative paths against the session's current directory, expands `~`, strips surrounding quotes or shell-escaped characters, and canonicalizes symlinks to match `process.cwd()`. `/cd` with no argument moves to `$HOME`; `/cd -` returns to the previous directory. Tab completion suggests subdirectories (including symlinks to directories) and `-`.
- **How it moves.** The extension writes the session JSONL into the target directory's session folder with an updated `cwd` header (preserving the session ID, permissions, and any `.acp.json` sidecar), switches Pi to it via `ctx.switchSession()`, and removes the old file only after the switch succeeds. Because Pi rebuilds its cwd-bound runtime on switch, tools, project settings, context files, skills, and the footer update to the new directory automatically. Cancelled switches leave the original session untouched. Unsaved sessions (`--no-session`) cannot be moved.

Run the tests with `node --test agent/extensions/cd/`.

## Restore the compact transcript

```sh
python3 patch-pi-ui.py
```

Collapsed `write` blocks show up to 100 words and 10 source lines. Click the block in fullscreen mode or press `Ctrl-O` to see the full content. File paths in `read` and `write` blocks use the Gruvbox theme’s aqua color.

The script supports the Pi 1.6.0, 1.6.1 and 1.7.0 npm builds and picks the one in `package.json`. It verifies the installed bundles before writing and must be run again after every Pi update, since an update replaces the bundles. For a version without an `add_build` entry, the script finds the bundles itself and patches only if every anchor matches exactly once in a single bundle; otherwise it stops without writing and names the patch, the step and the anchor that failed, with the closest code it found in the new bundles. The `ui-patch` extension runs the script when Pi starts. Link it with `ln -s "$PWD/agent/extensions/ui-patch" ~/.pi/agent/extensions/ui-patch`. Pi has already loaded its bundles by then, so on the first launch after an update the extension patches the files of the running Pi and asks you to restart it. The prompt uses the terminal’s native cursor and follows terminal focus reports. In tmux, this requires `focus-events on`. Use `python3 patch-pi-ui.py --undo` to restore the original bundles. The extension then leaves the UI alone, even across updates, until you apply the patch again by hand. For an installation outside `PATH`, pass `--package-dir` with the npm package directory. Restart Pi after applying or undoing the patch.
