import { useCallback, useEffect, useRef } from 'react';
import type React from 'react';

const GLOW_PROXIMITY_PX = 195;
const PARALLAX_PROXIMITY_PX = 135;
const LERP_MOTION = 0.15;
const LERP_SPOT = 0.24;
const REST_EPSILON = 0.0012;
const SPOT_EPSILON = 0.25;

interface CardMotionState {
  currentRx: number;
  currentRy: number;
  currentHover: number;
  currentGlow: number;
  targetRx: number;
  targetRy: number;
  targetHover: number;
  targetGlow: number;
  spotX: number;
  spotY: number;
  targetSpotX: number;
  targetSpotY: number;
  hasSpot: boolean;
  isAtRest: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const smoothFalloff = (distance: number, radius: number) => {
  if (distance <= 0) return 1;
  if (distance >= radius) return 0;
  const t = 1 - distance / radius;
  return t * t * (3 - 2 * t);
};

const prefersReducedMotion = () => (
  typeof window !== 'undefined'
  && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
);

const createInitialCardState = (): CardMotionState => ({
  currentRx: 0,
  currentRy: 0,
  currentHover: 0,
  currentGlow: 0,
  targetRx: 0,
  targetRy: 0,
  targetHover: 0,
  targetGlow: 0,
  spotX: 0,
  spotY: 0,
  targetSpotX: 0,
  targetSpotY: 0,
  hasSpot: false,
  isAtRest: true,
});

/**
 * Shared spatial light & parallax field across all `[data-parallax-card]` cards
 * inside `.about-screen` (both the top hero card and bottom core-feature cards).
 * Moving the cursor near or between two cards simultaneously illuminates and tilts
 * all neighboring cards within the spatial falloff radius.
 */
export function useAboutParallaxField(
  containerRef: React.RefObject<HTMLElement>,
  enabled = true,
) {
  const statesRef = useRef<Map<HTMLElement, CardMotionState>>(new Map());
  const cardsCacheRef = useRef<HTMLElement[]>([]);
  const rectsCacheRef = useRef<Map<HTMLElement, DOMRect>>(new Map());
  const pointerRef = useRef<{ clientX: number; clientY: number; active: boolean }>({
    clientX: 0,
    clientY: 0,
    active: false,
  });
  const pointerDirtyRef = useRef<boolean>(false);
  const rafIdRef = useRef<number>(0);
  const cardsDirtyRef = useRef<boolean>(true);
  const rectsDirtyRef = useRef<boolean>(true);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const collectCards = useCallback((): HTMLElement[] => {
    const container = containerRef.current;
    if (!container) return [];
    if (
      cardsDirtyRef.current
      || !cardsCacheRef.current.length
      || !cardsCacheRef.current[0]?.isConnected
    ) {
      cardsCacheRef.current = Array.from(container.querySelectorAll<HTMLElement>('[data-parallax-card]'));
      cardsDirtyRef.current = false;
      rectsDirtyRef.current = true;
    }
    return cardsCacheRef.current;
  }, [containerRef]);

  const refreshRects = useCallback((cards: HTMLElement[]) => {
    const cache = rectsCacheRef.current;
    cache.clear();
    for (const card of cards) {
      cache.set(card, card.getBoundingClientRect());
    }
    rectsDirtyRef.current = false;
  }, []);

  const updateTargetsFromPointer = useCallback((cards: HTMLElement[]) => {
    if (!cards.length) return;

    if (rectsDirtyRef.current || rectsCacheRef.current.size !== cards.length) {
      refreshRects(cards);
    }

    const { clientX, clientY, active } = pointerRef.current;
    const states = statesRef.current;

    for (const card of cards) {
      let state = states.get(card);
      if (!state) {
        state = createInitialCardState();
        states.set(card, state);
      }

      if (!active) {
        state.targetRx = 0;
        state.targetRy = 0;
        state.targetHover = 0;
        state.targetGlow = 0;
        continue;
      }

      const rect = rectsCacheRef.current.get(card);
      if (!rect || !rect.width || !rect.height) continue;

      const dxEdge = Math.max(rect.left - clientX, 0, clientX - rect.right);
      const dyEdge = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
      if (dxEdge >= GLOW_PROXIMITY_PX || dyEdge >= GLOW_PROXIMITY_PX) {
        state.targetGlow = 0;
        state.targetHover = 0;
        state.targetRx = 0;
        state.targetRy = 0;
        continue;
      }

      const edgeDistance = Math.hypot(dxEdge, dyEdge);
      const glowWeight = smoothFalloff(edgeDistance, GLOW_PROXIMITY_PX);
      if (glowWeight <= 0) {
        state.targetGlow = 0;
        state.targetHover = 0;
        state.targetRx = 0;
        state.targetRy = 0;
        continue;
      }

      const parallaxWeight = smoothFalloff(edgeDistance, PARALLAX_PROXIMITY_PX);
      const localX = clientX - rect.left;
      const localY = clientY - rect.top;
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;
      const normX = clamp((clientX - centerX) / (rect.width * 0.52), -1.12, 1.12);
      const normY = clamp((clientY - centerY) / (rect.height * 0.52), -1.12, 1.12);

      state.targetGlow = glowWeight;
      state.targetHover = parallaxWeight;
      state.targetRx = normX * parallaxWeight;
      state.targetRy = normY * parallaxWeight;
      state.targetSpotX = localX;
      state.targetSpotY = localY;
      state.isAtRest = false;

      if (!state.hasSpot) {
        state.spotX = localX;
        state.spotY = localY;
        state.hasSpot = true;
        card.style.setProperty('--mouse-x', `${localX.toFixed(1)}px`);
        card.style.setProperty('--mouse-y', `${localY.toFixed(1)}px`);
      }
    }
  }, [refreshRects]);

  const tick = useCallback(() => {
    if (!enabledRef.current) {
      rafIdRef.current = 0;
      return;
    }

    const cards = collectCards();
    if (pointerDirtyRef.current) {
      pointerDirtyRef.current = false;
      updateTargetsFromPointer(cards);
    }

    const states = statesRef.current;
    let stillAnimating = false;

    for (const card of cards) {
      const state = states.get(card);
      if (!state) continue;

      if (state.isAtRest && state.targetGlow === 0 && state.targetHover === 0) {
        continue;
      }

      state.currentRx += (state.targetRx - state.currentRx) * LERP_MOTION;
      state.currentRy += (state.targetRy - state.currentRy) * LERP_MOTION;
      state.currentHover += (state.targetHover - state.currentHover) * LERP_MOTION;
      state.currentGlow += (state.targetGlow - state.currentGlow) * LERP_MOTION;
      state.spotX += (state.targetSpotX - state.spotX) * LERP_SPOT;
      state.spotY += (state.targetSpotY - state.spotY) * LERP_SPOT;

      const atZeroRest = state.targetGlow === 0
        && state.targetHover === 0
        && state.currentGlow < REST_EPSILON
        && state.currentHover < REST_EPSILON
        && Math.abs(state.currentRx) < REST_EPSILON
        && Math.abs(state.currentRy) < REST_EPSILON;

      if (atZeroRest) {
        state.currentRx = 0;
        state.currentRy = 0;
        state.currentHover = 0;
        state.currentGlow = 0;
        state.isAtRest = true;
        if (!pointerRef.current.active) {
          state.hasSpot = false;
        }
        card.style.setProperty('--card-rx', '0');
        card.style.setProperty('--card-ry', '0');
        card.style.setProperty('--card-hover', '0');
        card.style.setProperty('--card-glow', '0');
        continue;
      }

      state.isAtRest = false;
      const converged = Math.abs(state.targetGlow - state.currentGlow) < REST_EPSILON
        && Math.abs(state.targetHover - state.currentHover) < REST_EPSILON
        && Math.abs(state.targetRx - state.currentRx) < REST_EPSILON
        && Math.abs(state.targetRy - state.currentRy) < REST_EPSILON
        && Math.abs(state.targetSpotX - state.spotX) < SPOT_EPSILON
        && Math.abs(state.targetSpotY - state.spotY) < SPOT_EPSILON;

      if (!converged) {
        stillAnimating = true;
      }

      card.style.setProperty('--card-rx', state.currentRx.toFixed(4));
      card.style.setProperty('--card-ry', state.currentRy.toFixed(4));
      card.style.setProperty('--card-hover', state.currentHover.toFixed(4));
      card.style.setProperty('--card-glow', state.currentGlow.toFixed(4));
      card.style.setProperty('--mouse-x', `${state.spotX.toFixed(1)}px`);
      card.style.setProperty('--mouse-y', `${state.spotY.toFixed(1)}px`);
    }

    if (stillAnimating || pointerDirtyRef.current) {
      rafIdRef.current = window.requestAnimationFrame(tick);
    } else {
      rafIdRef.current = 0;
    }
  }, [collectCards, updateTargetsFromPointer]);

  const ensureLoop = useCallback(() => {
    if (!rafIdRef.current && enabledRef.current) {
      rafIdRef.current = window.requestAnimationFrame(tick);
    }
  }, [tick]);

  const handlePointerMove = useCallback((event: React.PointerEvent<HTMLElement>) => {
    if (!enabledRef.current || event.pointerType === 'touch' || prefersReducedMotion()) return;
    pointerRef.current.clientX = event.clientX;
    pointerRef.current.clientY = event.clientY;
    pointerRef.current.active = true;
    pointerDirtyRef.current = true;
    ensureLoop();
  }, [ensureLoop]);

  const handlePointerLeave = useCallback(() => {
    pointerRef.current.active = false;
    rectsDirtyRef.current = true;
    pointerDirtyRef.current = true;
    if (enabledRef.current && !prefersReducedMotion()) {
      ensureLoop();
    }
  }, [ensureLoop]);

  const handleScroll = useCallback(() => {
    rectsDirtyRef.current = true;
    if (enabledRef.current && pointerRef.current.active && !prefersReducedMotion()) {
      pointerDirtyRef.current = true;
      ensureLoop();
    }
  }, [ensureLoop]);

  useEffect(() => {
    if (!enabled) {
      pointerRef.current.active = false;
      pointerDirtyRef.current = false;
      rectsDirtyRef.current = true;
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    }
  }, [enabled]);

  useEffect(() => {
    const markDirty = () => {
      cardsDirtyRef.current = true;
      rectsDirtyRef.current = true;
    };
    window.addEventListener('resize', markDirty);
    return () => {
      window.removeEventListener('resize', markDirty);
      if (rafIdRef.current) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = 0;
      }
    };
  }, []);

  return {
    onPointerEnter: handlePointerMove,
    onPointerMove: handlePointerMove,
    onPointerLeave: handlePointerLeave,
    onScroll: handleScroll,
  };
}
