---
name: developing-wow-addons
description: Use when writing, reviewing, testing, or releasing a World of Warcraft addon - Lua 5.1, .toc files, SavedVariables, events, secure templates, combat lockdown, taint, ADDON_ACTION_BLOCKED, Midnight secret values, or the WoW Forever client.
---

# Developing WoW Addons

## Overview

Addon code is always tainted, runs in Lua 5.1, and loses most control in combat. Design for that first; everything else is ordinary Lua.

## Rules

1. **Init on `ADDON_LOADED` for your name.** Check `arg1 == addonName`, then unregister. SavedVariables are not ready before it. Use `PLAYER_LOGIN` only for work that needs the world (spells, frames of other addons).
2. **SavedVariables:** one top-level table with `version`; run migrations, then deep-merge defaults (fill missing keys, replace wrong types). Leave data from a newer version untouched. Never save frames, functions, or secret values. The game writes them only at logout, quit, disconnect, or `/reload`.
3. **Combat:** never `SetAttribute`, `SetOverrideBinding*`, move, show, hide, or reparent a secure/protected frame while `InCombatLockdown()`. Queue the change; apply on `PLAYER_REGEN_ENABLED`. Choose in-combat behavior ahead of time with macro conditionals, state drivers, or secure snippets.
4. **Taint:** observe Blizzard code with `hooksecurefunc` / `HookScript` (post-hooks). Never replace Blizzard globals or write into Blizzard tables or frames' fields.
5. **Feature-detect.** `if C_X and C_X.Fn then`. `pcall` registering events that a client may lack (an unknown event throws).
6. **Version facts, not guesses.** Read the Interface number in game: `/dump select(4, GetBuildInfo())` (12.1.5 is `120105`). One `.toc` can list several: `## Interface: 120105, 16001`. List only builds you checked.

## Quick Reference

| Need | Read |
|---|---|
| TOC and clients, SavedVariables skeleton, events and timers, secure frames in combat, taint and `taintLog`, Midnight secret values and restrictions, Settings and menus, test layers, luacheck, packaging | `reference.md` |
| A fact not in this skill (API signature, event payload, removed API) | Gethe/wow-ui-source (`Blizzard_APIDocumentationGenerated/`, `Blizzard_Deprecated/`) and warcraft.wiki.gg. Check there before you write from memory. |

## Common Mistakes

| Mistake | Fix |
|---|---|
| Settings read at file load or `PLAYER_LOGIN` with no defaults merge | `ADDON_LOADED` + migrate + merge (rule 2) |
| Guessed `## Interface` number | `/dump select(4, GetBuildInfo())`; list every client |
| Compare, true/false test, arithmetic, `#`, or index on a value that can be secret (12.x, instances) | `issecretvalue and issecretvalue(v)` first; pass secrets straight to widgets (`..` and `format` are allowed) |
| `loadstring` on an import string or an addon message | Decode, validate into a new table, then swap |
| `EasyMenu` or `InterfaceOptions_AddCategory` from an old snippet | `MenuUtil` and the `Settings` API (`reference.md`) |
