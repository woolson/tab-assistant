import React from 'react';
import { SeasonalCanvasStage } from './SeasonalCanvasStage';

/**
 * 1. Winter theme ('winter') macaron sea-salt sky blue crystal + taro-lavender star accent.
 */
export const SeasonalBrandCrystal: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
    <circle cx="9.5" cy="10.8" r="6.2" fill="var(--seasonal-crystal-halo, rgba(248, 251, 255, 0.9))" />
    <g
      stroke="var(--seasonal-crystal-stroke, #5ea8ff)"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9.5 5.2v11.2" />
      <path d="M4.65 8l9.7 5.6" />
      <path d="M14.35 8l-9.7 5.6" />
      <path d="M8.1 6.55L9.5 7.6l1.4-1.05" strokeWidth="1.05" />
      <path d="M8.1 15.05L9.5 14l1.4 1.05" strokeWidth="1.05" />
      <path d="M5.4 9.95l1.6-.2-.5-1.5" strokeWidth="1.05" />
      <path d="M13.6 11.65l-1.6.2.5 1.5" strokeWidth="1.05" />
      <path d="M13.1 8.25l-.5 1.5 1.6.2" strokeWidth="1.05" />
      <path d="M5.9 13.35l.5-1.5-1.6-.2" strokeWidth="1.05" />
    </g>
    <circle cx="9.5" cy="10.8" r="1.4" fill="var(--seasonal-crystal-core, #45d1c0)" />
    <path
      d="M16.1 1.4l.72 1.98 1.98.72-1.98.72-.72 1.98-.72-1.98-1.98-.72 1.98-.72.72-1.98Z"
      fill="var(--seasonal-star-lavender, #a986fa)"
    />
    <circle cx="3.2" cy="4.6" r="0.95" fill="var(--seasonal-star-pink, #ff85a2)" opacity="0.9" />
  </svg>
);

/**
 * 2. Christmas theme ('christmas') mini macaron mint pine tree with mint trunk, draped cord & pastel fairy lights.
 */
export const SeasonalChristmasTreeCharm: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 22 22" width="18" height="18" fill="none" aria-hidden="true">
    {/* Mint trapezoid trunk (matching Nano Banana editorial tree) */}
    <path d="M9.7 16.5h2.6l.5 3.1a.6.6 0 0 1-.59.7H9.79a.6.6 0 0 1-.59-.7l.5-3.1Z" fill="var(--seasonal-tree-lower, #58d5c3)" />
    {/* Layered rounded pistachio-mint tiers */}
    <path
      d="M11 7.6l6.5 8.9c.36.5 0 1.2-.62 1.2H5.12c-.62 0-.98-.7-.62-1.2L11 7.6Z"
      fill="var(--seasonal-tree-lower, #5fd8c6)"
    />
    <path
      d="M11 4.2l4.95 7.2c.34.49-.01 1.15-.61 1.15H6.66c-.6 0-.95-.66-.61-1.15L11 4.2Z"
      fill="var(--seasonal-tree-upper, #7cead9)"
    />
    {/* Draped white cord + pastel fairy light drops */}
    <path d="M7.6 10.6c2.1 1.1 4.5 1.3 6.9.7M6.3 14.9c3.1 1.3 6.3 1.3 9.4 0" stroke="rgba(255,255,255,0.88)" strokeWidth="0.7" strokeLinecap="round" />
    <circle cx="9.1" cy="11.4" r="1.05" fill="#ff82a4" />
    <circle cx="13.2" cy="11.6" r="1.0" fill="#78beff" />
    <circle cx="8.3" cy="15.8" r="1.05" fill="#b594ff" />
    <circle cx="12.7" cy="15.9" r="1.05" fill="#ffd66c" />
    {/* Rounded lemon-cream top star */}
    <path
      d="M11 0.7l.76 1.88 1.88.76-1.88.76L11 5.98l-.76-1.88-1.88-.76 1.88-.76L11 0.7Z"
      fill="var(--seasonal-tree-star, #ffd666)"
    />
  </svg>
);

/**
 * 3. New Year's Day theme ('newYear') macaron taro-lavender, strawberry-pink & mint starbursts.
 */
export const SeasonalNewYearCrown: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 22 22" width="18" height="18" fill="none" aria-hidden="true">
    <path
      d="M10.8 3.4l1.15 4.25 4.25 1.15-4.25 1.15-1.15 4.25-1.15-4.25L5.4 8.8l4.25-1.15L10.8 3.4Z"
      fill="var(--seasonal-ny-primary, #ff7e9e)"
    />
    <circle cx="10.8" cy="8.8" r="1.25" fill="#fff7fa" />
    <path
      d="M17.2 1.8l.55 1.65 1.65.55-1.65.55-.55 1.65-.55-1.65-1.65-.55 1.65-.55.55-1.65Z"
      fill="var(--seasonal-ny-secondary, #a784fa)"
    />
    <circle cx="4.6" cy="13.8" r="1.1" fill="var(--seasonal-ny-mint, #45d2c0)" opacity="0.92" />
  </svg>
);

/**
 * 4. Lunar New Year ('springFestival') tilted 3D-ellipse macaron strawberry-pink firecracker + star spark.
 */
export const SeasonalSpringFirecrackerCharm: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 22 22" width="18" height="18" fill="none" aria-hidden="true">
    <g transform="rotate(18 10.5 12.5)">
      <rect
        x="6.9"
        y="6.8"
        width="7.2"
        height="12.4"
        rx="2"
        fill="var(--seasonal-sf-pink, #ff789a)"
      />
      <ellipse cx="10.5" cy="7.2" rx="3.6" ry="1.15" fill="#ffa8c0" />
      <rect x="6.9" y="8.6" width="7.2" height="1.45" fill="var(--seasonal-sf-cream, #ffd972)" />
      <rect x="6.9" y="16" width="7.2" height="1.45" fill="var(--seasonal-sf-cream, #ffd972)" />
      <rect x="8" y="8.4" width="1.1" height="9.4" rx="0.55" fill="rgba(255,255,255,0.28)" />
      <path d="M10.5 7c0-1.6.75-2.6 1.85-3.3" stroke="#f0cf95" strokeWidth="1.15" strokeLinecap="round" />
    </g>
    {/* Concave 4-point fuse spark & pastel confetti accents */}
    <path
      d="M15.4 1.2l.68 1.78 1.78.68-1.78.68-.68 1.78-.68-1.78-1.78-.68 1.78-.68.68-1.78Z"
      fill="var(--seasonal-sf-cream, #ffd972)"
    />
    <circle cx="4.3" cy="6.8" r="1.1" fill="var(--seasonal-sf-mint, #58dac8)" />
    <circle cx="18.5" cy="8.6" r="1.05" fill="#b594ff" />
  </svg>
);

/**
 * 5. Lantern Festival ('lanternFestival') peach-rose macaron palace lantern with lemon-cream tassel.
 */
export const SeasonalLanternCharm: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 22 22" width="18" height="18" fill="none" aria-hidden="true">
    <path d="M11 1.6v2.1" stroke="var(--seasonal-lf-cream, #f9c75e)" strokeWidth="1.25" strokeLinecap="round" />
    <ellipse cx="11" cy="9.6" rx="5.8" ry="5.1" fill="var(--seasonal-lf-peach, #ff8092)" />
    <ellipse cx="11" cy="9.6" rx="3.3" ry="3.7" fill="var(--seasonal-lf-glow, #ffe396)" opacity="0.78" />
    <path
      d="M8.3 4.9c-1.5 2.9-1.5 6.5 0 9.4M13.7 4.9c1.5 2.9 1.5 6.5 0 9.4"
      stroke="var(--seasonal-lf-cream, #ffe194)"
      strokeWidth="0.95"
      strokeLinecap="round"
    />
    <rect x="8.3" y="3.7" width="5.4" height="1.55" rx="0.75" fill="var(--seasonal-lf-cream, #f9c75e)" />
    <rect x="8.5" y="14" width="5" height="1.5" rx="0.75" fill="var(--seasonal-lf-cream, #f9c75e)" />
    <path
      d="M11 15.5v4.2M9.7 16.2l-.5 3M12.3 16.2l.5 3"
      stroke="var(--seasonal-lf-cream, #f9c75e)"
      strokeWidth="1.1"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Renders all brand corner charms; CSS reveals only the active `html[data-seasonal="..."]` charm.
 */
export const SeasonalBrandAccents: React.FC = () => (
  <>
    <SeasonalBrandCrystal className="brand-seasonal-accent is-winter" />
    <SeasonalChristmasTreeCharm className="brand-seasonal-accent is-christmas" />
    <SeasonalNewYearCrown className="brand-seasonal-accent is-newYear" />
    <SeasonalSpringFirecrackerCharm className="brand-seasonal-accent is-springFestival" />
    <SeasonalLanternCharm className="brand-seasonal-accent is-lanternFestival" />
  </>
);

/**
 * Minimal 12px holiday glyph for QuickSearch footer brand echo.
 */
export const SeasonalMiniCrystal: React.FC<{ className?: string }> = ({ className }) => (
  <svg className={className} viewBox="0 0 14 14" width="12" height="12" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.15" strokeLinecap="round">
      <path d="M6.2 2.2v9.2" />
      <path d="M2.22 4.5l7.96 4.6" />
      <path d="M10.18 4.5L2.22 9.1" />
    </g>
    <path
      d="M11.6 1.1l.45 1.25 1.25.45-1.25.45-.45 1.25-.45-1.25-1.25-.45 1.25-.45.45-1.25Z"
      fill="var(--qs-seasonal-star, #ff88a6)"
    />
  </svg>
);

const SkyLanternSvg: React.FC<{ width: number; height: number; idSuffix: string }> = ({ width, height, idSuffix }) => {
  const bodyGrad = `ta-sky-lantern-${idSuffix}`;
  const glowGrad = `ta-sky-glow-${idSuffix}`;
  return (
    <svg viewBox="0 0 28 36" width={width} height={height} fill="none">
      <defs>
        <linearGradient id={bodyGrad} x1="14" y1="3" x2="14" y2="27" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff7c94" />
          <stop offset="56%" stopColor="#ffa57e" />
          <stop offset="100%" stopColor="#ffe18c" />
        </linearGradient>
        <radialGradient id={glowGrad} cx="50%" cy="76%" r="52%">
          <stop offset="0%" stopColor="#fff9e2" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#ffd27d" stopOpacity="0.52" />
          <stop offset="100%" stopColor="#ff9a85" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="14" cy="22" r="12" fill={`url(#${glowGrad})`} />
      <path
        d="M6.2 10.5C6.8 5.6 10 3.2 14 3.2s7.2 2.4 7.8 7.3c.45 3.6-.8 9.2-2.6 14.3H8.8C7 19.7 5.75 14.1 6.2 10.5Z"
        fill={`url(#${bodyGrad})`}
      />
      <path
        d="M10.4 3.8c-.9 5.5-.7 13.6.4 21M17.6 3.8c.9 5.5.7 13.6-.4 21"
        stroke="rgba(255, 246, 218, 0.5)"
        strokeWidth="0.8"
      />
      <ellipse cx="14" cy="24.8" rx="5.2" ry="1.35" fill="#e8747c" stroke="#ffe08a" strokeWidth="0.8" />
      <circle cx="14" cy="24.6" r="1.8" fill="#fff9db" />
      <path d="M14 26.2v4.6" stroke="#fbc868" strokeWidth="0.95" strokeLinecap="round" />
    </svg>
  );
};

/**
 * Feature toggle for the bottom-left periodic seasonal animation stage.
 * Currently disabled so only the top-left brand accents & aurora wash are shown.
 */
export const ENABLE_SEASONAL_CORNER_STAGE = false;

/**
 * Unified bottom-left corner seasonal stage:
 * - 'christmas':       Macaron mint Christmas tree with twinkling pastel fairy lights
 * - 'newYear':         Macaron pastel weeping-willow fireworks
 * - 'springFestival':  Macaron firecrackers popping into 3D tumbling pastel confetti
 * - 'winter':          Falling macaron crystal snowflakes
 * - 'lanternFestival': Preserved floating Kongming sky lanterns
 */
export const SeasonalCornerStage: React.FC<{ variant?: 'sidebar' | 'sidepanel' }> = ({
  variant = 'sidebar',
}) => {
  if (!ENABLE_SEASONAL_CORNER_STAGE) return null;

  return (
    <>
      <SeasonalCanvasStage variant={variant} />

      {/* Lantern Festival floating sky lanterns (motion preserved intact) */}
      <div className={`seasonal-corner-stage lantern-festival-stage is-${variant}`} aria-hidden="true">
        <div className="lantern-warm-mist" />
        <div className="floating-sky-lantern is-primary">
          <div className="floating-sky-lantern-sway">
            <SkyLanternSvg width={25} height={32} idSuffix={`${variant}-1`} />
          </div>
        </div>
        <div className="floating-sky-lantern is-secondary">
          <div className="floating-sky-lantern-sway">
            <SkyLanternSvg width={18} height={23} idSuffix={`${variant}-2`} />
          </div>
        </div>
        <div className="floating-sky-lantern is-distant">
          <div className="floating-sky-lantern-sway">
            <SkyLanternSvg width={13} height={17} idSuffix={`${variant}-3`} />
          </div>
        </div>
      </div>
    </>
  );
};
