import { useEffect, useState } from 'react';
import { backgroundSaves } from './saves';

/** Background saves that do not wait for the AI once the page is hidden, closed or left. */
export function useSaves() {
  const [failed, setFailed] = useState(0);
  const [saves] = useState(() => backgroundSaves(setFailed));
  useEffect(() => {
    const hidden = () => document.visibilityState === 'hidden' && saves.hurry();
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', saves.hurry);
    return () => {
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', saves.hurry);
      saves.hurry();
    };
  }, [saves]);
  return { saves, failed };
}
