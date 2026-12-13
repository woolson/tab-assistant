import React, { useEffect, useMemo, useState } from 'react';
import {
  BRAND_HANDWRITING_INTERVAL_MS,
  BRAND_WORDMARK_STROKES,
  startHandwritingReplayLoop,
} from './brandWordmarkMotion';

interface BrandWordmarkProps {
  className?: string;
}

export const BrandWordmark: React.FC<BrandWordmarkProps> = ({ className }) => {
  const reducedMotionQuery = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), []);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(() => reducedMotionQuery.matches);
  const [playCycle, setPlayCycle] = useState(0);
  const gradientId = useMemo(
    () => `ta-brand-ink-${Math.random().toString(36).slice(2, 9)}`,
    [],
  );

  useEffect(() => {
    const updateReducedMotion = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    reducedMotionQuery.addEventListener('change', updateReducedMotion);
    return () => reducedMotionQuery.removeEventListener('change', updateReducedMotion);
  }, [reducedMotionQuery]);

  useEffect(() => {
    if (prefersReducedMotion) return undefined;
    return startHandwritingReplayLoop({
      intervalMs: BRAND_HANDWRITING_INTERVAL_MS,
      onReplay: () => setPlayCycle(prev => prev + 1),
    });
  }, [prefersReducedMotion]);

  return (
    <span className={`brand-handwritten-wordmark${className ? ` ${className}` : ''}`}>
      <span className="brand-handwritten-sr">TabAssistant</span>
      <svg
        className="brand-handwritten-svg"
        viewBox="0 0 242 48"
        fill="none"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="15%" x2="100%" y2="85%">
            <stop offset="0%" stopColor="var(--brand-ink-start, currentColor)" />
            <stop offset="54%" stopColor="var(--brand-ink-mid, currentColor)" />
            <stop offset="100%" stopColor="var(--brand-ink-end, currentColor)" />
          </linearGradient>
        </defs>
        <g
          key={prefersReducedMotion ? 'static' : playCycle}
          stroke={`url(#${gradientId})`}
          strokeWidth={3.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {BRAND_WORDMARK_STROKES.map((segment, index) => (
            <path
              key={index}
              d={segment.d}
              pathLength={1}
              strokeWidth={segment.strokeWidth}
              className={
                prefersReducedMotion
                  ? 'brand-handwritten-stroke is-static'
                  : `brand-handwritten-stroke${segment.isDot ? ' is-dot' : ''}`
              }
              style={
                prefersReducedMotion
                  ? undefined
                  : ({
                    '--stroke-delay': `${segment.delayMs}ms`,
                    '--stroke-duration': `${segment.durationMs}ms`,
                  } as React.CSSProperties)
              }
            />
          ))}
        </g>
      </svg>
    </span>
  );
};

export default BrandWordmark;
