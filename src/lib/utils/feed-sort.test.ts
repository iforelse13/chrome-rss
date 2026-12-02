import { describe, expect, it } from 'vitest';
import type { Feed } from '@/types';
import { sortFeedsByPinned } from './feed-sort';

function makeFeed(id: string, sortOrder: number, isPinned?: boolean): Feed {
  return {
    id,
    url: `https://example.test/${id}`,
    title: id,
    sortOrder,
    updateInterval: 15,
    lastFetchTime: 0,
    lastFetchStatus: 'success',
    unreadCount: 0,
    createdAt: 1,
    updatedAt: 1,
    isPinned,
  };
}

describe('sortFeedsByPinned', () => {
  it('puts pinned feeds before unpinned ones', () => {
    const feeds = [makeFeed('a', 1), makeFeed('b', 2, true), makeFeed('c', 3)];

    expect(sortFeedsByPinned(feeds).map(f => f.id)).toEqual(['b', 'a', 'c']);
  });

  it('keeps the relative order of multiple pinned feeds and of the rest', () => {
    const feeds = [
      makeFeed('a', 1),
      makeFeed('b', 2, true),
      makeFeed('c', 3),
      makeFeed('d', 4, true),
      makeFeed('e', 5),
    ];

    expect(sortFeedsByPinned(feeds).map(f => f.id)).toEqual(['b', 'd', 'a', 'c', 'e']);
  });

  it('leaves the order untouched when nothing is pinned', () => {
    const feeds = [makeFeed('a', 1), makeFeed('b', 2), makeFeed('c', 3)];

    expect(sortFeedsByPinned(feeds).map(f => f.id)).toEqual(['a', 'b', 'c']);
  });

  it('falls back to createdAt when sortOrder is missing', () => {
    const withOrder = makeFeed('b', 10);
    const withoutOrder = { ...makeFeed('a', 0), sortOrder: undefined, createdAt: 5 };

    expect(sortFeedsByPinned([withOrder, withoutOrder]).map(f => f.id)).toEqual(['a', 'b']);
  });

  it('does not mutate the input array', () => {
    const feeds = [makeFeed('a', 1), makeFeed('b', 2, true)];
    const original = feeds.map(f => f.id);

    sortFeedsByPinned(feeds);

    expect(feeds.map(f => f.id)).toEqual(original);
  });
});
