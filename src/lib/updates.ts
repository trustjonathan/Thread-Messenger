export type UpdatePhase = 'before' | 'during' | 'after';

export interface UpdateAnnouncement {
  version: string;
  phase: UpdatePhase;
  title: string;
  body: string;
  startsAt: string;
  endsAt: string;
}

/**
 * Time-boxed maintenance announcements. This list is intentionally empty:
 * shipped features belong in the evergreen /whats-new changelog, not in a
 * banner that expires. Add an entry here only for a real, scheduled window
 * where sending may be briefly paused.
 */
export const UPDATES: UpdateAnnouncement[] = [];

function dismissedKey(version: string, phase: UpdatePhase): string {
  return `thread:update-dismissed:${version}:${phase}`;
}

export function isUpdateDismissed(version: string, phase: UpdatePhase): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(dismissedKey(version, phase)) === '1';
  } catch {
    return false;
  }
}

export function dismissUpdate(version: string, phase: UpdatePhase): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(dismissedKey(version, phase), '1');
  } catch {
    // ignore
  }
}

export function pickActiveUpdate(
  updates: UpdateAnnouncement[],
  nowMs: number,
): UpdateAnnouncement | null {
  let active: UpdateAnnouncement | null = null;
  let activeStartMs = -Infinity;

  for (const entry of updates) {
    const startMs = new Date(entry.startsAt).getTime();
    const endMs = new Date(entry.endsAt).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) continue;
    if (nowMs >= startMs && nowMs < endMs && startMs > activeStartMs) {
      active = entry;
      activeStartMs = startMs;
    }
  }

  return active;
}

export function getActiveUpdate(now?: string): UpdateAnnouncement | null {
  const reference = now ? new Date(now) : new Date();
  if (Number.isNaN(reference.getTime())) return null;
  return pickActiveUpdate(UPDATES, reference.getTime());
}
