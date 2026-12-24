import { controlSizes } from "./tokens.js";

/** Text-field heights by size: Swift `mokunTextFieldChrome(height:)`; large is `MokunControlSize.textField`. */
export const fieldHeights = {
  compact: 28,
  regular: 32,
  settings: controlSizes.settingsControl,
  navigation: controlSizes.row,
  large: controlSizes.textFieldHeight
} as const;
