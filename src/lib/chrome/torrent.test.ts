// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { collectTorrents, formatFileSize, pickTorrentUrl, sanitizeTorrentFilename } from './torrent';

describe('pickTorrentUrl', () => {
  it('优先取 application/x-bittorrent 类型的附件', () => {
    const url = pickTorrentUrl({
      enclosures: [
        { url: 'https://cdn.test/cover.jpg', type: 'image/jpeg' },
        { url: 'https://mikan.test/a.torrent', type: 'application/x-bittorrent' },
      ],
    });

    expect(url).toBe('https://mikan.test/a.torrent');
  });

  it('miobt 那种跳转链接靠 type 识别（URL 不含 .torrent）', () => {
    const url = pickTorrentUrl({
      enclosures: [
        { url: 'http://v2.uploadbt.com/?r=down&hash=c8dc', type: 'application/x-bittorrent' },
      ],
    });

    expect(url).toBe('http://v2.uploadbt.com/?r=down&hash=c8dc');
  });

  it('nyaa 那种没有 type 时按 .torrent 后缀识别', () => {
    const url = pickTorrentUrl({
      enclosures: [{ url: 'https://nyaa.test/download/1.torrent' }],
    });

    expect(url).toBe('https://nyaa.test/download/1.torrent');
  });

  it('没有种子附件时返回 undefined', () => {
    expect(pickTorrentUrl({ enclosures: [{ url: 'https://cdn.test/a.jpg', type: 'image/jpeg' }] })).toBeUndefined();
    expect(pickTorrentUrl({})).toBeUndefined();
    expect(pickTorrentUrl({ enclosures: [] })).toBeUndefined();
  });

  it('magnet 不会被当作可下载的 .torrent 附件', () => {
    expect(collectTorrents({
      enclosures: [{ url: 'magnet:?xt=urn:btih:ABCDEF1234567890', type: 'application/x-bittorrent' }],
    } as never)).toEqual([]);
  });
});

describe('sanitizeTorrentFilename', () => {
  it('去掉文件系统非法字符', () => {
    expect(sanitizeTorrentFilename('a/b\\c:d*e?f"g<h>i|j')).toBe('a b c d e f g h i j');
  });

  it('压缩连续空白并去掉首尾空格', () => {
    expect(sanitizeTorrentFilename('   某番   01   ')).toBe('某番 01');
  });

  it('保留中文与括号', () => {
    expect(sanitizeTorrentFilename('[喵萌奶茶屋] 药师少女的独语 - 56 [1080p]'))
      .toBe('[喵萌奶茶屋] 药师少女的独语 - 56 [1080p]');
  });

  it('超长标题被截断，不产生巨型文件名', () => {
    const name = sanitizeTorrentFilename('あ'.repeat(500));
    expect(name.length).toBeLessThanOrEqual(180);
  });

  it('全是非法字符时给出兜底名', () => {
    expect(sanitizeTorrentFilename('///***')).toBe('download');
  });
});

describe('formatFileSize', () => {
  it('字节数转人类可读', () => {
    expect(formatFileSize(61761128)).toBe('58.9 MB');
    expect(formatFileSize(1024)).toBe('1.0 KB');
    expect(formatFileSize(0)).toBe('0 B');
  });

  it('未知大小返回 undefined，不显示 0 B', () => {
    expect(formatFileSize(undefined)).toBeUndefined();
  });
});
