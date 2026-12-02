import type { Feed } from '@/types';

/**
 * 调度心跳（分钟）。
 *
 * Chrome alarms 的最小粒度是 1 分钟，且每条 alarm 都会唤醒 Service Worker，
 * 所以不为每个 feed 建独立 alarm，而是用一个全局心跳，每次唤醒时按 feed 自己的
 * 间隔挑出到期的。心跳取 5 分钟：
 * - 1 分钟会让 SW 每小时唤醒 60 次，而绝大多数 feed 的间隔都在 15 分钟以上，
 *   多出来的唤醒只是空转，费电且没有收益；
 * - 5 分钟相对原来的 15 分钟全局周期，调度延迟最多 5 分钟，
 *   对 5 分钟级别的「高频源」也够用。
 */
export const SCHEDULER_HEARTBEAT_MINUTES = 5;

/**
 * 到期判断的容差。上一次抓取是在 alarm 触发「之后」才完成并写回 lastFetchTime 的，
 * 因此下一次心跳来到名义到期点时，已流逝时间总比间隔少一点（抓取耗时）；
 * 不留容差会让 15 分钟的源实际退化成每 20 分钟才更新一次。
 * 容差必须小于心跳，否则同一次心跳可能被重复计入。
 */
export const SCHEDULER_TOLERANCE_MS = 60_000;

/** 全局默认间隔也非法时的兜底值，等同于历史固定 15 分钟。 */
export const FALLBACK_UPDATE_INTERVAL_MINUTES = 15;

export function normalizeUpdateInterval(
  interval: number | undefined,
  defaultInterval?: number
): number {
  if (typeof interval === 'number' && Number.isFinite(interval) && interval > 0) {
    return interval;
  }
  if (
    typeof defaultInterval === 'number' &&
    Number.isFinite(defaultInterval) &&
    defaultInterval > 0
  ) {
    return defaultInterval;
  }
  return FALLBACK_UPDATE_INTERVAL_MINUTES;
}

/**
 * feed 是否到了该抓取的时间。
 *
 * 只依赖数据库里的 lastFetchTime，不依赖内存状态：Service Worker 随时可能被
 * 休眠重启，任何内存里的「上次检查时间」都会丢失。
 */
export function isFeedDue(
  feed: Pick<Feed, 'updateInterval' | 'lastFetchTime'>,
  now: number,
  defaultInterval: number,
  toleranceMs: number = SCHEDULER_TOLERANCE_MS
): boolean {
  const lastFetchTime = feed.lastFetchTime;
  // 从未成功抓取过（或时间戳损坏）的 feed 一律视为到期
  if (typeof lastFetchTime !== 'number' || !Number.isFinite(lastFetchTime) || lastFetchTime <= 0) {
    return true;
  }

  const intervalMs =
    normalizeUpdateInterval(feed.updateInterval, defaultInterval) * 60 * 1000;

  return now - lastFetchTime + toleranceMs >= intervalMs;
}

/**
 * 从全部 feed 中挑出本次心跳需要更新的。
 * force（用户手动刷新）忽略间隔，全部更新。
 */
export function selectFeedsToUpdate(
  feeds: Feed[],
  now: number,
  defaultInterval: number,
  force = false
): Feed[] {
  if (force) return feeds;
  return feeds.filter(feed => isFeedDue(feed, now, defaultInterval));
}
