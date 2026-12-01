# AGENTS.md

This file provides guidance to coding agents (Claude Code, Codex, Pi) when working with code in this repository.

## Repository Overview

Personal dotfiles configuration using [Dotbot](https://github.com/anishathalye/dotbot) for installation and symlink management. Configures macOS development environment with terminal, shell, keyboard remappings, window management, and editor settings.

## Git Flow

Commits should be done against the main branch the majority of the time. Only use feature branches for larger changes that require multiple commits or a PR.

## Build & Development Commands

### Installation
```bash
make install          # Run dotbot install script (./install)
make link            # Run dotbot link only (./install --only link)
```

### Karabiner (Keyboard Remapping)
```bash
make karabiner       # Build karabiner.json from TypeScript
make karabiner-dev   # Watch mode with auto-rebuild
# Direct: bun run karabiner/karabiner.ts
```

### VS Code Extensions
```bash
make vscode-install  # Install extensions from vscode/extensions.txt
make vscode-save     # Save current extensions to extensions.txt
```

### Homebrew
```bash
make brew           # Save Brewfile snapshot + cleanup
make brew-restore   # Install Homebrew and restore from Brewfile
```

### System Configuration
```bash
make macos          # Apply macOS defaults from macos/set-defaults.sh
make claude         # Apply Claude Code defaults from claude/set-defaults.sh
make claude-plugins # Sync Claude Code local plugins
```

### AI Agents
```bash
make ai-install     # Full setup: claude, claude-plugins, claude-verbs, codex-plugins, skills-restore
make codex-plugins  # Register Codex marketplace, install/refresh plugins
make skills-restore # Reinstall third-party skills from agents/.skill-lock.json
make skills-update  # Update third-party skills to latest
```

## Architecture

### Claude Code Configuration (`claude/`)
Claude Code customizations symlinked to `~/.claude/` via dotbot glob pattern.

**Important:** Global agent instructions live in `agents/AGENTS.md`, NOT the root `./AGENTS.md` (project docs for this repo). One file serves every agent via symlinks:
- `~/.claude/CLAUDE.md` (Claude Code)
- `~/.codex/AGENTS.md` (Codex)
- `~/.agents/AGENTS.md`, `~/.pi/agent/AGENTS.md`

When iterating on global instructions, edit `agents/AGENTS.md`.

**Directory structure:**
- `local-plugins/`: Plugins with hooks (auto-approve, git-guardrails, sounds, tmux-agent-status); `superpowers-custom` is a git-sourced entry in `marketplace.json`
- `commands/`: Custom slash commands (sidebar.md)
- `set-defaults.sh`: Claude Code defaults (`make claude`)

**Plugin sync:** `make claude-plugins` runs `update-local-plugins.sh` to sync plugins to `~/.claude/local-plugins/`.

### Shared Skills (`skills/`)
Root `skills/*` is symlinked to `~/.claude/skills/` and `~/.agents/skills/` (Codex). `claude/skills` is excluded from the `claude/*` glob. Pi uses its own `pi/skills/`.

Third-party skills are pinned in `agents/.skill-lock.json` and installed side by side with dotfiles-owned skills.

### Codex Configuration (`codex/`)
- `local-plugins/`: Codex marketplace (`.agents/plugins/marketplace.json`) and plugins (git-guardrails)
- `update-local-plugins.sh`: Registers marketplace, installs/refreshes plugins (`make codex-plugins`)

See `codex/local-plugins/README.md` for Codex hook differences.

### Karabiner Configuration (`karabiner/`)
TypeScript-based Karabiner-Elements config using Bun.

**Key files:**
- `karabiner.ts`: Main config, builds JSON
- `lib/hyper.ts`: Hyper key helpers (`hyper()`, `hyperCmd()`, `hyperFocusApp()`)
- `lib/conditions.ts`: App-based conditions
- `lib/apps.ts`: Application mappings
- `lib/remap.ts`: Basic key remapping utilities

**Hyper key setup:**
- CapsLock → `left_shift + left_control + left_option`
- CapsLock alone → Escape
- CapsLock+Cmd → `left_shift + left_control + left_option + left_command`

**Architecture pattern:** Export rule builders from `lib/`, compose in main `karabiner.ts` using `KarabinerComplexModifications` class.

### ZSH Configuration (`zsh/`)
**Main file:** `zshrc.zsh` (symlinked to `~/.zshrc`)

Uses [zgenom](https://github.com/jandamm/zgenom) plugin manager with:
- oh-my-zsh base + plugins
- [Powerlevel10k](https://github.com/romkatv/powerlevel10k) theme
- Custom config: `p10k.customizations.zsh`
- Aliases: `../aliases/*.aliases.sh` (sourced from `$DOTFILES/aliases`)
- Functions: `../functions/*.sh` (sourced from `$DOTFILES/functions`)

**Loading order:** zgenom plugins → p10k theme → customizations → aliases → functions

### Shell Aliases & Functions
**Aliases** (`aliases/`): Organized by tool (git, node, zsh, claude, vim)

**Functions** (`functions/`): fzf-based utilities, git helpers, Claude commands
- `git.functions.sh`: Git workflow helpers
- `claude.functions.sh`: Claude Code integration
- `fpr.sh`, `fyr.sh`: fzf PR/year selectors
- `gl.sh`: Enhanced git log (`gl` = formatted log; `gli` = interactive fzf browser with delta preview)

#### Writing fzf functions

- **Global defaults apply to every call.** Grep `FZF_DEFAULT_OPTS` in `zsh/zshrc.zsh` (theme in `zsh/fzf-theme*.sh`) and read current values before overriding — the preview may default to hidden (`nohidden` forces it), prompt/bindings may already be set. Omit `--prompt` to reuse the default.
- **Can't test the UI headlessly** (fzf blocks on `/dev/tty`). Verify pieces: `zsh -n` for syntax, run `--preview`/bind commands standalone, dry-run bind strings via `sh -c` (`open`→`echo`). Test the live UI in a real terminal. See `gli` in `gl.sh` for a worked example.
- **Push the resolved command to history** with `print -rs -- "<cmd>"` when a picker runs an action on the selection, so it's re-runnable via ↑/`ctrl-r`. Quote interpolated values with `${(q)var}`. Existing usage: `gswb` (`git.functions.sh`), `fpr.sh`, `clplans.sh`.

### Dotbot Installation (`install.conf.yaml`)
Dotbot handles:
1. Submodule init
2. Homebrew setup via `macos/setup-homebrew.sh`
3. vim-plug download
4. Symlink creation (supports glob patterns, platform conditionals)
5. mise activation (version manager for node, pnpm, bun, go)
6. Git config via `git/set-gitconfig.sh`

**Symlink pattern:** Uses `path:` for single files, `glob: true` for directories. `force: true` overwrites existing.

**Before adding symlinks:** Check `install.conf.yaml` for existing glob patterns that may already cover the path (e.g., `claude/*` covers all subdirectories).

### macOS Defaults (`macos/set-defaults.sh`)
Bash script setting macOS preferences via `defaults write`. Categories:
- System (show hidden folders, keyboard backlight)
- Keyboard/Mouse (key repeat, smart quotes off, tap-to-click)
- Finder
- Dock
- Safari

Run after OS install or updates.

### Testing
Claude and Codex local plugins are bash scripts. Tests are plain bash scripts named `*.test.sh`. CI runs only `claude/local-plugins/*/scripts/*.test.sh`, plus `shellcheck`:
```bash
claude/local-plugins/git-guardrails/scripts/git-guardrails.test.sh
codex/local-plugins/git-guardrails/scripts/git-guardrails.test.sh
codex/update-local-plugins.test.sh
```

## TypeScript Build Patterns

**Karabiner:** Bun with no deps → single `karabiner.json` output
