export type AppName =
  | 'chrome'
  | 'vscode'
  | 'ghostty'
  | 'slack'
  | 'spotify'
  | 'notion'
  | 'discord'
  | 'linear'
  | 'herdr'
  | 'codex'
  | 'cmux'

export const appMap: Record<AppName, { bundle: string; name: string }> = {
  chrome: { bundle: 'com.google.Chrome', name: 'Google Chrome' },
  vscode: { bundle: 'com.microsoft.VSCode', name: 'Visual Studio Code' },
  linear: { bundle: 'com.linear', name: 'Linear' },
  slack: { bundle: 'com.tinyspeck.slackmacgap', name: 'Slack' },
  spotify: { bundle: 'com.spotify.client', name: 'Spotify' },
  notion: { bundle: 'notion.id', name: 'Notion' },
  ghostty: { bundle: 'com.mitchellh.ghostty', name: 'Ghostty' },
  discord: { bundle: 'com.hnc.Discord', name: 'Discord' },
  codex: { bundle: 'com.openai.codex', name: 'Codex' },
  herdr: { bundle: 'dev.herdr.app', name: 'Herdr' },
  cmux: { bundle: 'com.cmuxterm.app', name: 'cmux' },
}
