// Inactivity lock choices, in minutes. 0 = never: only the OS screen lock, the profile's
// last window closing and a browser restart lock it (and the button / Alt+Shift+L).
export const IDLE_CHOICES = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 0];

// Chromium caps chrome.idle's detection interval at 4 h (idle_api.cc kMaxThreshold).
// A longer choice waits the rest with an alarm once chrome.idle reports "idle".
export const IDLE_API_MAX_MIN = 240;
export const detectionSecs = (idleMin) => Math.min(idleMin || IDLE_API_MAX_MIN, IDLE_API_MAX_MIN) * 60;

/** What a chrome.idle state change means: { lock }, { waitMin } (alarm), { clear } or {}. */
export function idleStep(state, idleMin) {
  if (state === 'active') return { clear: true };
  if (state === 'locked') return { lock: true };
  if (!idleMin) return {};
  if (idleMin <= IDLE_API_MAX_MIN) return { lock: true };
  return { waitMin: idleMin - IDLE_API_MAX_MIN };
}
