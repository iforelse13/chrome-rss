import type { Feed } from '@/types';

/**
 * Sidebar ordering: pinned feeds float to the top, everything else keeps the
 * existing sortOrder order (falling back to createdAt). Both groups keep their
 * relative order because Array.prototype.sort is stable.
 */
export function sortFeedsByPinned(feeds: Feed[]): Feed[] {
  return [...feeds].sort((a, b) => {
    const pinDelta = Number(!!b.isPinned) - Number(!!a.isPinned);
    if (pinDelta !== 0) return pinDelta;
    return (a.sortOrder ?? a.createdAt) - (b.sortOrder ?? b.createdAt);
  });
}
