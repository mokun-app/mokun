import { useEffect, useRef } from "react";

/**
 * Runs `reload` when `value` changes after mount (never for the first value),
 * for a list that follows a runtime counter. `when` narrows which changes count.
 */
export function useReloadOnChange<T>(
  value: T,
  reload: () => void,
  when: (previous: T, next: T) => boolean = () => true
): void {
  const seen = useRef(value);
  const latest = useRef({ reload, when });
  latest.current = { reload, when };
  useEffect(() => {
    const previous = seen.current;
    seen.current = value;
    if (!Object.is(previous, value) && latest.current.when(previous, value)) {
      latest.current.reload();
    }
  }, [value]);
}
