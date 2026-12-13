/** Older-page loading for the transcript: a shared loading flag and one fetch per arrival at the top. */

import { useCallback, useRef, useState } from "react";

/** @provenance design - px from the top that count as "at the top" */
const OLDER_TOP_THRESHOLD = 40;

export function useOlderPaging(
  olderAvailable: boolean,
  onLoadOlder: (() => Promise<void>) | undefined
): { loading: boolean; loadOlder: () => void; onScrollTop: (scrollTop: number) => void } {
  const [loading, setLoading] = useState(false);
  // Armed while the reader is away from the top; the prepend anchor moves the
  // reader off the top after a page, which re-arms the next arrival.
  const armed = useRef(true);
  const loadOlder = useCallback((): void => {
    if (!onLoadOlder) return;
    setLoading(true);
    void onLoadOlder().finally(() => setLoading(false));
  }, [onLoadOlder]);
  const onScrollTop = (scrollTop: number): void => {
    if (scrollTop > OLDER_TOP_THRESHOLD) {
      armed.current = true;
    } else if (armed.current && olderAvailable && !loading) {
      armed.current = false;
      loadOlder();
    }
  };
  return { loading, loadOlder, onScrollTop };
}
