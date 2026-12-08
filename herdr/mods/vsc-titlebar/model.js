// The actions the split button offers. Built-ins have fixed ids; user scripts are "script:<id>".

export const BUILTINS = [
  { id: "vscode", label: "Open in VS Code", short: "Open", icon: "vscode" },
  { id: "finder", label: "Open in Finder", short: "Finder", icon: "file-directory" },
  { id: "pr", label: "Open PR on GitHub", short: "PR", icon: "git-pull-request" },
  { id: "copy", label: "Copy path", short: "Copy", icon: "copy" },
];

export const SCRIPT_ICONS = ["play", "test", "lint", "configure", "build", "debug"];

// The button face: the last action run, else VS Code. A deleted script falls back too.
export function faceOf(last, scripts) {
  if (last?.startsWith("script:")) {
    const script = scripts.find((s) => `script:${s.id}` === last);
    if (script) return { id: last, label: script.name, short: script.name, icon: `action-${scriptIcon(script.icon)}`, script };
  }
  return BUILTINS.find((a) => a.id === last) ?? BUILTINS[0];
}

export function scriptIcon(name) {
  return SCRIPT_ICONS.includes(name) ? name : "play";
}
