// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  FALLBACK_UPDATE_INTERVAL_MINUTES,
  SCHEDULER_HEARTBEAT_MINUTES,
  SCHEDULER_TOLERANCE_MS,
  isFeedDue,
  normalizeUpdateInterval,
  selectFeedsToUpdate,
} from './feed-scheduler';
import type { Feed } from '@/types';

const MINUTE = 60_000;
const NOW = 1_700_000_000_000;

function makeFeed(overrides: Partial<Feed> = {}): Feed {
  return {
    id: 'feed-1',
    url: 'https://example.com/feed.xml',
    title: 'Example',
    updateInterval: 15,
    lastFetchTime: NOW - 10 * MINUTE,
    lastFetchStatus: 'success',
    unreadCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('normalizeUpdateInterval', () => {
  it('保留有效间隔', () => {
    expect(normalizeUpdateInterval(30, 15)).toBe(30);
  });

  it('间隔为 0、负数、NaN 时回退到全局默认', () => {
    expect(normalizeUpdateInterval(0, 20)).toBe(20);
    expect(normalizeUpdateInterval(-5, 20)).toBe(20);
    expect(normalizeUpdateInterval(Number.NaN, 20)).toBe(20);
    expect(normalizeUpdateInterval(Number.POSITIVE_INFINITY, 20)).toBe(20);
  });

  it('全局默认也非法时回退到兜底值', () => {
    expect(normalizeUpdateInterval(0, 0)).toBe(FALLBACK_UPDATE_INTERVAL_MINUTES);
    expect(normalizeUpdateInterval(undefined, Number.NaN)).toBe(FALLBACK_UPDATE_INTERVAL_MINUTES);
  });
});

describe('isFeedDue', () => {
  it('未到期时跳过', () => {
    const feed = makeFeed({ updateInterval: 15, lastFetchTime: NOW - 10 * MINUTE });
    expect(isFeedDue(feed, NOW, 15)).toBe(false);
  });

  it('已到期时更新', () => {
    const feed = makeFeed({ updateInterval: 15, lastFetchTime: NOW - 16 * MINUTE });
    expect(isFeedDue(feed, NOW, 15)).toBe(true);
  });

  it('走各自间隔：同一次心跳里 5 分钟的源到期、60 分钟的源还不到', () => {
    const fast = makeFeed({ id: 'fast', updateInterval: 5, lastFetchTime: NOW - 5 * MINUTE });
    const slow = makeFeed({ id: 'slow', updateInterval: 60, lastFetchTime: NOW - 20 * MINUTE });
    expect(isFeedDue(fast, NOW, 15)).toBe(true);
    expect(isFeedDue(slow, NOW, 15)).toBe(false);
  });

  it('从未抓取过的 feed 视为到期', () => {
    expect(isFeedDue(makeFeed({ lastFetchTime: 0 }), NOW, 15)).toBe(true);
    expect(isFeedDue(makeFeed({ lastFetchTime: Number.NaN }), NOW, 15)).toBe(true);
  });

  it('lastFetchTime 在未来（时钟回拨）时不算到期', () => {
    expect(isFeedDue(makeFeed({ lastFetchTime: NOW + 5 * MINUTE }), NOW, 15)).toBe(false);
  });

  it('间隔无效时用全局默认值判断', () => {
    const invalid = makeFeed({ updateInterval: 0, lastFetchTime: NOW - 10 * MINUTE });
    expect(isFeedDue(invalid, NOW, 15)).toBe(false);

    const invalidAndDue = makeFeed({ updateInterval: -1, lastFetchTime: NOW - 16 * MINUTE });
    expect(isFeedDue(invalidAndDue, NOW, 15)).toBe(true);

    // 默认值本身非法也应能判断，而不是永远不到期
    const nanInterval = makeFeed({ updateInterval: Number.NaN, lastFetchTime: NOW - 100 * MINUTE });
    expect(isFeedDue(nanInterval, NOW, Number.NaN)).toBe(true);
  });

  it('容忍心跳带来的误差（抓取开始到写入 lastFetchTime 的时间差）', () => {
    // 5 分钟心跳：上一轮在 t=0 抓取，写入时间晚几秒，t=5 时只差 4 分 58 秒
    const justUnder = makeFeed({ updateInterval: 5, lastFetchTime: NOW - (5 * MINUTE - 2_000) });
    expect(isFeedDue(justUnder, NOW, 15)).toBe(true);

    // 容差只吸收抖动，不会把 15 分钟的源提前到 10 分钟
    const tooEarly = makeFeed({ updateInterval: 15, lastFetchTime: NOW - 13 * MINUTE });
    expect(isFeedDue(tooEarly, NOW, 15)).toBe(false);
  });

  it('容差可以显式关掉，得到严格的间隔语义', () => {
    const justUnder = makeFeed({ updateInterval: 15, lastFetchTime: NOW - 15 * MINUTE + 2_000 });
    expect(isFeedDue(justUnder, NOW, 15, 0)).toBe(false);
    expect(isFeedDue(justUnder, NOW, 15)).toBe(true);
  });

  it('心跳常量为 5 分钟，不影响单个 feed 的间隔', () => {
    expect(SCHEDULER_HEARTBEAT_MINUTES).toBe(5);
    expect(SCHEDULER_TOLERANCE_MS).toBe(MINUTE);
  });
});

describe('selectFeedsToUpdate', () => {
  it('只返回到期的 feed', () => {
    const due = makeFeed({ id: 'due', updateInterval: 5, lastFetchTime: NOW - 6 * MINUTE });
    const notDue = makeFeed({ id: 'not-due', updateInterval: 60, lastFetchTime: NOW - 6 * MINUTE });

    expect(selectFeedsToUpdate([due, notDue], NOW, 15).map(f => f.id)).toEqual(['due']);
  });

  it('force 时忽略到期判断，返回全部 feed', () => {
    const due = makeFeed({ id: 'due', updateInterval: 5, lastFetchTime: NOW - 6 * MINUTE });
    const notDue = makeFeed({ id: 'not-due', updateInterval: 60, lastFetchTime: NOW - 1 * MINUTE });

    expect(selectFeedsToUpdate([due, notDue], NOW, 15, true).map(f => f.id)).toEqual(['due', 'not-due']);
  });

  it('没有 feed 时返回空数组', () => {
    expect(selectFeedsToUpdate([], NOW, 15)).toEqual([]);
  });
});
