/** Byte and entry caps shared by source admission and the in-process ZIP readers. */

export const MAX_DOCUMENT_SOURCE_BYTES = 64 * 1024 * 1024; // @provenance cap
export const MAX_DOCUMENT_ARCHIVE_ENTRIES = 10_000; // @provenance cap
export const MAX_DOCUMENT_ARCHIVE_ENTRY_BYTES = 64 * 1024 * 1024; // @provenance cap
export const MAX_DOCUMENT_ARCHIVE_EXPANDED_BYTES = 256 * 1024 * 1024; // @provenance cap
