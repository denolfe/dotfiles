// The centered window title: "<project> - <branch>", as VS Code shows the open folder.

export function titleText(project, branch) {
  if (project && branch) return `${project} - ${branch}`;
  return project || branch || "Herdr";
}

// The repo's name from git's common dir, so a linked worktree shows its repo, not its own folder.
export function projectName(commonDir, cwd) {
  if (commonDir) {
    const parts = commonDir.replace(/\/+$/, "").split("/");
    const last = parts.pop();
    if (last === ".git") return parts.pop() ?? null;
    return last.replace(/\.git$/, "") || null;
  }
  if (!cwd) return null;
  return cwd.replace(/\/+$/, "").split("/").pop() || null;
}
