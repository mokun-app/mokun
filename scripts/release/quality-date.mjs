/** Shared UTC calendar-date semantics for release/quality waivers. */
export function isValidUtcDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** Active through the recorded UTC date; expires on the following calendar day. */
export function isUtcDateActive(expiresAt, now = new Date()) {
  if (!isValidUtcDate(expiresAt)) return false;
  const today = new Date(now.getTime());
  const todayKey = [today.getUTCFullYear(), today.getUTCMonth() + 1, today.getUTCDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
  return todayKey <= expiresAt;
}
