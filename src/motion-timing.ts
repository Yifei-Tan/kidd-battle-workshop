// Keep CSS animations and their JavaScript reveal/cleanup timers in sync.
export const EFFECT_TIME_SCALE = 1.3;
export const effectDuration = (milliseconds: number) =>
  Math.round(milliseconds * EFFECT_TIME_SCALE);
