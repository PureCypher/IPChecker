import { useEffect, useState } from 'react';

/**
 * Returns true when the user has requested reduced motion via the OS/browser
 * `prefers-reduced-motion: reduce` media feature.
 *
 * SSR-safe: defaults to `false` (motion allowed) when `window` is unavailable,
 * then corrects on the client once the media query resolves.
 */
export function usePrefersReducedMotion(): boolean {
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };

    mq.addEventListener('change', handleChange);
    // Sync in case the value changed between initial render and effect mount.
    setPrefersReducedMotion(mq.matches);

    return () => mq.removeEventListener('change', handleChange);
  }, []);

  return prefersReducedMotion;
}
