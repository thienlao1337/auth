import { useEffect, useState } from 'react';

/**
 * Wall-clock time that re-renders on each `stepMs` boundary (aligned to the
 * clock, not to mount time), so every code rotates on the same frame.
 */
export function useNow(stepMs = 1_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let handle: ReturnType<typeof setTimeout>;
    const schedule = () => {
      handle = setTimeout(
        () => {
          setNow(Date.now());
          schedule();
        },
        stepMs - (Date.now() % stepMs) + 1,
      );
    };
    schedule();
    return () => clearTimeout(handle);
  }, [stepMs]);
  return now;
}
