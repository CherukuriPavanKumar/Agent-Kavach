// Notices WSL, which is Linux inside Windows.

export const WSL_TEXT = `This is WSL, which is Linux inside Windows, and there is no Chrome or Brave in it.
Your browser is probably on the Windows side. Kavach can't connect the two yet.

What works instead: install Claude Code on Windows itself, then run this setup in PowerShell.
Nothing was changed.`;

export function isWsl(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, release: string): boolean {
  return platform === "linux" && (Boolean(env.WSL_DISTRO_NAME) || /microsoft/i.test(release));
}
