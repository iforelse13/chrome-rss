// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { getAttachmentBackfill } from './feed-fetcher';
import type { Article, RSSItem } from '@/types';

function article(overrides: Partial<Article> = {}): Article {
  return {
    id: 'a1',
    feedId: 'f1',
    title: '某番 - 01',
    link: 'http://example.test/show-1.html',
    guid: 'http://example.test/show-1.html',
    pubDate: Date.now(),
    isRead: false,
    isStarred: false,
    createdAt: Date.now(),
    ...overrides,
  };
}

function item(overrides: Partial<RSSItem> = {}): RSSItem {
  return {
    title: '某番 - 01',
    link: 'http://example.test/show-1.html',
    ...overrides,
  };
}

describe('getAttachmentBackfill', () => {
  it('旧文章缺附件字段时，补齐 enclosure', () => {
    const updates = getAttachmentBackfill(
      article(),
      item({
        enclosures: [
          { url: 'http://v2.uploadbt.com/?r=down&hash=abc', type: 'application/x-bittorrent' },
        ],
      })
    );

    expect(updates).not.toBeNull();
    expect(updates?.enclosures).toHaveLength(1);
    expect(updates?.enclosures?.[0].url).toBe('http://v2.uploadbt.com/?r=down&hash=abc');
  });

  it('旧文章缺附件、新数据也没有附件时，返回 null 不做无谓写入', () => {
    expect(getAttachmentBackfill(article(), item())).toBeNull();
  });

  it('已经有附件的文章不重复写入', () => {
    const existing = article({
      enclosures: [{ url: 'http://old.test/1.torrent', type: 'application/x-bittorrent' }],
    });

    const updates = getAttachmentBackfill(
      existing,
      item({ enclosures: [{ url: 'http://new.test/2.torrent', type: 'application/x-bittorrent' }] })
    );

    expect(updates).toBeNull();
  });

  it('已有 enclosures 但缺 magnets 时，只补 magnets', () => {
    const existing = article({
      enclosures: [{ url: 'https://nyaa.test/download/1.torrent' }],
    });

    const updates = getAttachmentBackfill(
      existing,
      item({ magnets: ['magnet:?xt=urn:btih:abc'] })
    );

    expect(updates).not.toBeNull();
    expect(updates?.magnets).toEqual(['magnet:?xt=urn:btih:abc']);
    // 不应把 enclosures 一起重写
    expect(updates?.enclosures).toBeUndefined();
  });

  it('旧文章缺 seeders/size 时补齐（nyaa 场景）', () => {
    const existing = article({
      enclosures: [{ url: 'https://nyaa.test/download/1.torrent' }],
    });

    const updates = getAttachmentBackfill(
      existing,
      item({ seeders: 13, leechers: 14, size: '1.8 GiB', category: 'Anime' })
    );

    expect(updates?.seeders).toBe(13);
    expect(updates?.leechers).toBe(14);
    expect(updates?.size).toBe('1.8 GiB');
    expect(updates?.category).toBe('Anime');
  });

  it('已有值不被覆盖，只补空缺', () => {
    const existing = article({
      enclosures: [{ url: 'https://old.test/1.torrent' }],
      seeders: 5,
    });

    const updates = getAttachmentBackfill(existing, item({ seeders: 99, leechers: 7 }));

    expect(updates?.seeders).toBeUndefined();
    expect(updates?.leechers).toBe(7);
  });
});
