export const LEGACY_CUSTOM_SLOT_ID = "default";

export const CUSTOM_PROVIDER_PREFIX = "custom:";

/** Wire id for a custom slot (`default` stays the legacy `custom` provider). */
export function customProviderWireId(slotId: string): string {
  const id = slotId.trim();
  if (!id || id === LEGACY_CUSTOM_SLOT_ID) return "custom";
  return id.startsWith(CUSTOM_PROVIDER_PREFIX) ? id : `${CUSTOM_PROVIDER_PREFIX}${id}`;
}

/** Slot id for `custom` / `custom:<id>`, or undefined when not a custom provider. */
export function parseCustomSlotId(provider: string): string | undefined {
  const id = provider.trim();
  if (!id) return undefined;
  if (id === "custom") return LEGACY_CUSTOM_SLOT_ID;
  if (id.startsWith(CUSTOM_PROVIDER_PREFIX)) {
    return id.slice(CUSTOM_PROVIDER_PREFIX.length).trim() || LEGACY_CUSTOM_SLOT_ID;
  }
  return undefined;
}

export function isCustomProviderId(provider: string): boolean {
  return parseCustomSlotId(provider) !== undefined;
}
