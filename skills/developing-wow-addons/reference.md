# WoW Addon Reference

## TOC and clients

- Several clients: prefer one comma list, `## Interface: 120105, 16001` (since 10.2.7). Use one file per client with a suffix (`MyAddon_Mainline.toc`) only when the file lists differ.
- The `.toc` base name equals the folder name (`MyAddon/MyAddon.toc`). `/reload` finds new files. A loaded `.toc` that you delete or rename needs a full client restart.
- Localized fields come after the plain field: `## Title`, then `## Title-deDE`. Custom `## X-` fields (`X-Curse-Project-ID`) are read with `C_AddOns.GetAddOnMetadata(name, field)`.

| Client                 | Interface                                    | Notes                                                |
| ---------------------- | -------------------------------------------- | ---------------------------------------------------- |
| Retail 12.x (Midnight) | `MMmmpp`: 12.1.0 is 120100, 12.1.5 is 120105 | Secret values; addons get no combat log events       |
| WoW Forever            | 16001 and later                              | Its API set is not public. Feature-detect each call. |

## Addon skeleton

```lua
local addonName, ns = ...
local DEFAULTS = { version = 2, profile = { enabled = true, position = { x = 0, y = 0 } } }
-- [n] upgrades a version n-1 table; runs before the merge, so create any table it writes to
local MIGRATIONS = {
    [2] = function(db)
        db.profile = db.profile or {}
        db.profile.enabled, db.enabled = db.enabled, nil
    end,
}

local function mergeDefaults(target, defaults)
    for key, value in pairs(defaults) do
        if type(value) == "table" then
            if type(target[key]) ~= "table" then target[key] = {} end
            mergeDefaults(target[key], value)
        elseif type(target[key]) ~= type(value) then
            target[key] = value
        end
    end
    return target
end

local events = CreateFrame("Frame")
local handlers = {}

function handlers.ADDON_LOADED(name)
    if name ~= addonName then return end
    events:UnregisterEvent("ADDON_LOADED")
    local db = MyAddonDB or { version = DEFAULTS.version }
    if (db.version or 1) > DEFAULTS.version then
        -- a newer release wrote this data; leave it intact and run on defaults
        ns.db = mergeDefaults({}, DEFAULTS)
        return
    end
    for v = (db.version or 1) + 1, DEFAULTS.version do
        if MIGRATIONS[v] then MIGRATIONS[v](db) end
        db.version = v
    end
    MyAddonDB = mergeDefaults(db, DEFAULTS)
    ns.db = MyAddonDB
end

events:SetScript("OnEvent", function(_, event, ...) handlers[event](...) end)
for event in pairs(handlers) do events:RegisterEvent(event) end
```

- Run migrations before the merge, so a renamed key does not get a default first.
- The merge also replaces a value whose type differs from its default (a hand-edited or corrupted file).
- Data with a newer `version` comes from a later release (the player went back to an old one). Do not migrate or write it.
- Test the load with no data, current data, data from each shipped version, and wrong types.
- A deep merge does not shrink arrays or logs. Trim them in a migration.
- The game writes SavedVariables to disk at logout, disconnect, quit and `/reload`. `PLAYER_LOGOUT` is the last event before the write. A crash loses the changes of that session.
- Store dates with `GetServerTime()`. `GetTime()` is the computer's uptime, so a saved `GetTime()` value means nothing after a restart.

## Events and timers

- `frame:RegisterUnitEvent("UNIT_HEALTH", "player")` takes up to 4 units.
- `PLAYER_ENTERING_WORLD(isInitialLogin, isReloadingUi)` fires on every loading screen. Do one-time work only when one of the two is true.
- Check an event before you register it: `C_EventUtils.IsEventValid(event)` where it exists, else `pcall`.
- `C_Timer.After` cannot be cancelled. Use `C_Timer.NewTimer(seconds, fn)` and `timer:Cancel()`, or a generation counter that an old callback checks before it does work.

## Combat lockdown and secure frames

- Display updates (cooldown sweep, textures, text) are allowed in combat. A hybrid works: a secure button for the click, with a plain overlay frame for the display.
- **The player wants to change a secure action during a fight.**
  - A slash command or settings change cannot apply in combat. Save the choice at once, queue the attribute change, and tell the player that the change applies when combat ends.
  - To switch during a fight, set up every option before combat. Then choose between them with a modifier, a state driver, or a secure snippet on the key press.
- **Range:** retail has `C_Spell.EnableSpellRangeCheck(spell, true)` plus `SPELL_RANGE_CHECK_UPDATE`. Other clients: poll every 0.2 s or more, only while the frame is shown.

## Taint

- Your addon's code and its SavedVariables are tainted. Taint spreads to every value and global they write, and to the execution path that reads them. It stays until a reload.
- In combat, Blizzard code that runs on a tainted path cannot call protected functions (`ADDON_ACTION_BLOCKED`). The error names the addon the client blames. Do not assume that addon started the chain.
- Find the start of the chain with `/console taintLog 1`. The client writes `Logs/taint.log` at intervals and at logout. Levels 2, 3 and 4 add tainted reads and writes of globals, upvalues and table fields.
- Then turn off all other addons. If the error stops, turn them back on half at a time.
- `C_Timer.After(0, fn)` only defers work, which helps with re-entry and order. It does not remove taint.
- `hooksecurefunc` cannot be removed. Guard each hook with a flag, so a second init does not add it again.
- Midnight: changing anchors, parents, or visibility of Blizzard frames can make their positions secret and break Blizzard code later in the chain. Leave Blizzard frames as they are, or change them only out of combat.

## Midnight secret values (12.x)

- In instances, combat, M+, raids and PvP, many API returns are secret. Tainted code cannot compare them, test them as true or false, do arithmetic on them, use `#` on them, index them, or use them as table keys. Each of these is an immediate Lua error.
- `..` and `string.format` are allowed on secret strings and numbers.
- Check with `issecretvalue(v)`, `canaccessvalue(v)` and `canaccesstable(t)`. `type(v)` still returns `"number"`. These functions exist only on 12.x, so write `issecretvalue and issecretvalue(v)` in code that also runs on other clients.
- `ADDON_RESTRICTION_STATE_CHANGED(type, state)` fires before a restriction starts and after it ends. Types: `Combat`, `Encounter`, `ChallengeMode`, `PvPMatch`, `Map`, `Chat` (`Enum.AddOnRestrictionType`). Use it to turn features off and on. `C_RestrictedActions.IsAddOnRestrictionActive(type)` returns false while that event runs, so read `state` there.
- `StatusBar:SetValue` and `Cooldown:SetCooldown` accept secret values directly. For any other widget, check in game.
- Addons get no combat log events, and addon messages in instances are restricted. Disable or adapt those features.

## Options panel and menus (retail 11.0+)

```lua
local category = Settings.RegisterVerticalLayoutCategory("MyAddon")
local setting = Settings.RegisterAddOnSetting(category, "MyAddon_Enabled", "enabled",
    ns.db.profile, Settings.VarType.Boolean, "Enabled", true)
Settings.CreateCheckbox(category, setting, "Turn the addon on or off.")
Settings.RegisterAddOnCategory(category)
-- open it from a slash command: Settings.OpenToCategory(category:GetID())

MenuUtil.CreateContextMenu(ownerFrame, function(owner, rootDescription)
    rootDescription:CreateButton("Reset position", resetPosition)
end)
```

- Register the category once, after `ADDON_LOADED`, and keep the returned object.
- The `Settings` table is not on every client. Feature-detect it, and use a plain panel where it is missing.
- `EasyMenu` was removed in 11.0.0. `UIDropDownMenu` stays only for old addons. Use `MenuUtil` (examples in `Blizzard_Menu/11_0_0_MenuImplementationGuide.lua`).
- Change a CVar only after the player opts in. Save the old value and restore it when the feature is turned off.

## API changes

- When a patch breaks an API, read `Blizzard_Deprecated/` in Gethe/wow-ui-source for the replacement.
- Keep three failures apart: the API does not exist (feature-detect), the data is not loaded yet (retry on its event), the call is restricted (tell the player). Do not return `nil` for all three.

## Testing

| Layer                | Proves                                                     | Tools                                          |
| -------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| Pure logic, offline  | Logic in plain Lua functions                               | Busted, Mechanic `sandbox.test`                |
| Whole addon, offline | Load order, events                                         | wowless (headless client, pre-alpha)           |
| In game              | Real API, taint, combat lockdown, secret values, rendering | WoWUnit (`## OptionalDeps: WoWUnit`), Mechanic |

- Offline tests prove logic only. Taint, protected calls, secret values and rendering need the game.
- If a test needs many WoW mocks, move the logic out of the view code into a plain module.
- An offline harness fires login events in the client's order: `ADDON_LOADED` (once per addon), `PLAYER_LOGIN`, `PLAYER_ENTERING_WORLD(true, false)`, then `SPELLS_CHANGED`. `VARIABLES_LOADED` has no fixed place and can come after `PLAYER_ENTERING_WORLD`.

## Debugging and release

- BugGrabber saves errors in `WTF/Account/<ACCOUNT>/SavedVariables/!BugGrabber.lua`. Read that file to triage errors without the game.
- Before each release:
  1. Do a fresh install with the SavedVariables deleted.
  2. Check that settings persist after `/reload` and after a full client restart.
  3. Enter and leave combat, and check for "action blocked".
  4. Test a zone change, an instance, a spec change, a form or stance, and a vehicle.
  5. Lint with `luacheck`. It has no built-in WoW set: use `std = "lua51"`, list the WoW API in `read_globals` (or define `stds.wow` in `.luacheckrc`), list your own globals in `globals`, and `exclude_files = { "Libs/" }`.
- Package with BigWigsMods/packager on a tag push:
  - `.pkgmeta` `externals:` fetches libraries into `Libs/`. `ignore:` drops tracked dev files (tests, offline harness). The packager always drops dotfiles and untracked or git-ignored files.
  - Build-type blocks drop lines per client: `#@retail@` ... `#@end-retail@` in the TOC, `--@retail@` ... `--@end-retail@` in Lua. Game types include `retail`, `classic`, `mists` and `forever`.
  - Upload tokens: `CF_API_TOKEN`, `GH_API_TOKEN`, `WOWI_API_TOKEN`, `WAGO_API_TOKEN`.
- Check the zip: one top-level folder with the `.toc` name, every path in the TOC and XML exists with the same letter case, no dev files. Compare it with the last package (file count and size).
