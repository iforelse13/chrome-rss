import type { Feed } from '@/types';

/**
 * 侧栏排序：置顶的订阅源排在前面，其余按原有 sortOrder 排列（缺失时回退
 * createdAt）。两组内部都保持原有相对顺序 —— Array.prototype.sort 是稳定排序。
 */
export function sortFeedsByPinned(feeds: Feed[]): Feed[] {
  return [...feeds].sort((a, b) => {
    const pinDelta = Number(!!b.isPinned) - Number(!!a.isPinned);
    if (pinDelta !== 0) return pinDelta;
    return (a.sortOrder ?? a.createdAt) - (b.sortOrder ?? b.createdAt);
  });
}
