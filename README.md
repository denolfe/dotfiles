# denolfe's dotfiles

[![Actions Status](https://github.com/denolfe/dotfiles/workflows/Dotfiles%20Install/badge.svg)](https://github.com/denolfe/dotfiles/actions)
[![Powered by dotbot][dbshield]][dblink]

[dblink]: https://github.com/anishathalye/dotbot
[dbshield]: https://img.shields.io/badge/powered%20by-dotbot-blue?style=flat

> Personal dotfiles configuration

![Image](preview.png)

| Component                                | Tool                                                          | Config                                                                    |
| ---------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Installation                             | [Dotbot](https://github.com/anishathalye/dotbot)              | [install.conf.yaml](./install.conf.yaml)                                  |
| Terminal                                 | [Ghostty](https://ghostty.org)                                | [config](./ghostty/config)                                                |
| Prompt                                   | [Powerlevel10k](https://github.com/romkatv/powerlevel10k)     | [customizations](./zsh/p10k.customizations.zsh), [config](./zsh/p10k.zsh) |
| .zshrc                                   | [oh-my-zsh](https://github.com/robbyrussell/oh-my-zsh)        | [.zshrc](./zsh/zshrc.zsh)                                                 |
| Global Key Rebinds, Hyper Key, App Focus | [Karabiner](https://karabiner-elements.pqrs.org/)             | [karabiner.ts](./karabiner/karabiner.ts)                                  |
| Claude AI Agent                          | [Claude Code](https://docs.anthropic.com/en/docs/claude-code) | [claude/](./claude/)                                                      |
| Codex AI Agent                           | [Codex](https://github.com/openai/codex)                      | [codex/](./codex/)                                                        |
| Pi AI Agent                              | [Pi](https://github.com/earendil-works/pi-coding-agent)       | [pi/](./pi/)                                                              |

## [Makefile](./Makefile)

- Install with dotbot
- Homebrew save/restore
- VS Code extension save/restore
- Karabiner config compilation
- Install MacOS defaults
- AI agent setup (Claude, Codex plugins, shared skills)
- tmux plugin install

## Shared Agent Config

### [AGENTS.md](./agents/AGENTS.md)

One global instructions file, symlinked to `~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`, `~/.agents/AGENTS.md`, and `~/.pi/agent/AGENTS.md`.

- **Critical partner mindset** - Question assumptions, prioritize truth over agreement, be extremely concise
- **Communication prose** - ASD-STE100 Simplified Technical English, bottom line up front, one concrete next action
- **Git guidance** - Separate commit and push, rebase over large upstream merges, worktrees via `git-gtr`, Conventional Commits
- **TypeScript patterns** - Single object params, types over interfaces, functions over classes, pure functions
- **Commenting** - 1-2 lines unless justified, explain "why", no fossil comments

### [Skills](./skills/)

Symlinked to `~/.claude/skills/` and `~/.agents/skills/`. Third-party skills are pinned in [.skill-lock.json](./agents/.skill-lock.json) (`make skills-restore`, `make skills-update`).

| Skill               | Description                                                          |
| ------------------- | -------------------------------------------------------------------- |
| audit-tests         | Find low-value, tautological, or mock-only tests on the branch       |
| build               | Implement a plan file task by task with subagents, then review       |
| defer               | Capture a fix-later note without breaking flow                       |
| diff-review         | Review a diff, branch, or PR for bugs, regressions, and cleanups     |
| doubt               | Verify every claim behind an answer against code, docs, or prior art |
| ghostty-config      | Configure Ghostty terminal, lookup settings and themes               |
| markdown-formatting | Format/lint markdown files with markdownlint                         |
| pr                  | Create a PR or update its body from the repo template                |
| search              | Web search with parallel queries                                     |
| slice               | Break an approved spec into vertical-slice tasks                     |
| source-check        | Fetch current docs for APIs, libraries, and tools                    |
| spec                | Interview the user, then write the agreed design to a spec file      |
| standards           | Check current work against the shared coding standards               |
| task                | Create a task file for a feature or task                             |
| userscripts         | Write Tampermonkey/Violentmonkey userscripts                         |
| viewmd              | Preview rendered markdown in an adjacent tmux pane                   |

## [Claude Code](./claude/)

### Statusline

- Directory, git branch, PR#, staged/modified/untracked counts, model name, context % gradient bar

<img src="statusline.png" alt="Statusline" width="600"/>
<img src="context-bar.gif" alt="Statusline"/>

### Slash Commands

| Command    | Description                                                |
| ---------- | ---------------------------------------------------------- |
| `/sidebar` | Fork the current conversation into a new tmux pane         |

### [Plugins](./claude/local-plugins/)

Declared in [marketplace.json](./claude/local-plugins/.claude-plugin/marketplace.json), synced with `make claude-plugins`.

| Plugin                                                         | Purpose                                                          |
| -------------------------------------------------------------- | ---------------------------------------------------------------- |
| [auto-approve](./claude/local-plugins/auto-approve/)           | Auto-approves compound bash commands when each part is allowed   |
| [git-guardrails](./claude/local-plugins/git-guardrails/)       | Blocks `git add -A/.`, prompts for `--amend` and `--no-verify`   |
| [sounds](./claude/local-plugins/sounds/)                       | Audio notifications (PermissionRequest, Stop)                    |
| [tmux-agent-status](./claude/local-plugins/tmux-agent-status/) | Tmux agent status updates (6 events)                             |
| [superpowers-custom](https://github.com/denolfe/superpowers)   | Superpowers fork (brainstorming, TDD, debugging, plan workflows) |

### Spinner Verbs

Custom spinner verb themes (`make claude-verbs THEME=scifi`):
- **scifi** - "Beaming up", "Jumping to lightspeed", "Quantum leaping"...
- **peanut** - Peanuts-themed verbs

## [Codex](./codex/)

Local plugins live in [codex/local-plugins/](./codex/local-plugins/), synced with `make codex-plugins`.

| Plugin                                                  | Purpose                                                   |
| ------------------------------------------------------- | --------------------------------------------------------- |
| [git-guardrails](./codex/local-plugins/git-guardrails/) | Port of the Claude git-guardrails hook for Codex commands |

## [Pi Coding Agent](./pi/)

Pi customizations are symlinked to `~/.pi/agent/` by dotbot.

### Extensions

| Extension                                                 | Purpose                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------- |
| [statusline](./pi/extensions/statusline.ts)               | Footer with directory, git status, model, context, metrics, session |
| [git-guardrails](./pi/extensions/git-guardrails.ts)       | Git safety guardrails for Pi shell commands                         |
| [tmux-agent-status](./pi/extensions/tmux-agent-status.ts) | Tmux agent status updates                                           |

### Skills

| Skill                                                                         | Description                                              |
| ----------------------------------------------------------------------------- | -------------------------------------------------------- |
| [brainstorming](./pi/skills/brainstorming/)                                   | Explore intent, requirements, and design before building |
| [writing-plans](./pi/skills/writing-plans/)                                   | Write implementation plans from approved requirements    |
| [executing-plans](./pi/skills/executing-plans/)                               | Execute written plans with review checkpoints            |
| [subagent-driven-development](./pi/skills/subagent-driven-development/)       | Execute plans with subagents and review loops            |
| [verification-before-completion](./pi/skills/verification-before-completion/) | Require evidence before completion claims                |

## Keyboard Mappings

### Hyper Key modifier

- <kbd>CapsLock</kbd>
- <kbd>CapsLock</kbd>+<kbd>cmd</kbd>

### Directional Bindings (<kbd>CapsLock</kbd>) w/ Selection (<kbd>CapsLock</kbd>+<kbd>cmd</kbd>)

- <kbd>h</kbd><kbd>j</kbd><kbd>k</kbd><kbd>l</kbd> - VIM arrows
- <kbd>m</kbd> - Left one word
- <kbd>.</kbd> - Right one word
- <kbd>n</kbd> - Home
- <kbd>p</kbd> - End
- <kbd>i</kbd> - Page Up
- <kbd>u</kbd> - Page Down
- <kbd>cmd</kbd>+<kbd>i</kbd> - Top of page
- <kbd>cmd</kbd>+<kbd>u</kbd> - End of page

### Remappings

- <kbd>CapsLock</kbd>+<kbd>delete</kbd> - Forward delete
- <kbd>CapsLock</kbd>+<kbd>cmd</kbd>+<kbd>delete</kbd> - Forward delete word
- <kbd>CapsLock</kbd>+<kbd>a</kbd> - Spaces left
- <kbd>CapsLock</kbd>+<kbd>d</kbd> - Spaces right
- <kbd>CapsLock</kbd>+<kbd>s</kbd> - Mission Control
- <kbd>CapsLock</kbd> +<kbd>cmd</kbd>+<kbd>s</kbd> - Show all app windows

### Window Launch or Focus

- <kbd>CapsLock</kbd>+<kbd>g</kbd> - Google Chrome
- <kbd>CapsLock</kbd>+<kbd>c</kbd> - Visual Studio Code
- <kbd>CapsLock</kbd>+<kbd>;</kbd> - Ghostty
- <kbd>CapsLock</kbd>+<kbd>f</kbd> - Slack
- <kbd>CapsLock</kbd>+<kbd>v</kbd> - Spotify
- <kbd>CapsLock</kbd>+<kbd>r</kbd> - Notion

### Window Manager

_Migrated to [Raycast Window Manager](https://www.raycast.com/core-features/window-management)_

## Usage

_Prerequisites: python, git, zsh_

### Installation

```sh
git clone git@github.com:denolfe/dotfiles.git .dotfiles --recursive
cd .dotfiles
make install
```

### Other Tasks

Run `make ai-install` to set up Claude, Codex plugins, and shared agent skills
after linking the dotfiles. Run `make codex-plugins` to install or refresh only
the Codex marketplace and its plugins (requires Codex CLI and `jq`). Review new
or changed hooks through `/hooks` in Codex.

_[See Makefile](./Makefile)_
