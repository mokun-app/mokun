const PLATFORM_NAMES: Readonly<Record<string, string>> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux"
};

/** `macOS` / `Windows` / `Linux`; another platform keeps Node's name. */
export function platformName(platform: NodeJS.Platform = process.platform): string {
  return PLATFORM_NAMES[platform] ?? platform;
}
