// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { normalizeImageHostUrl } from './media';

describe('normalizeImageHostUrl', () => {
  it('imgur 页面链接转成直链', () => {
    expect(normalizeImageHostUrl('https://imgur.com/NJbDiPO')).toBe(
      'https://i.imgur.com/NJbDiPO.jpg'
    );
  });

  it('imgur 带查询参数也转换', () => {
    expect(normalizeImageHostUrl('https://imgur.com/NJbDiPO?foo=1')).toBe(
      'https://i.imgur.com/NJbDiPO.jpg'
    );
  });

  it('已经是 i.imgur.com 直链不动', () => {
    expect(normalizeImageHostUrl('https://i.imgur.com/abc123.png')).toBe(
      'https://i.imgur.com/abc123.png'
    );
  });

  it('imgur 相册页不转换（不是单图）', () => {
    const url = 'https://imgur.com/a/abcd123';
    expect(normalizeImageHostUrl(url)).toBe(url);
  });

  it('普通图床地址不动', () => {
    const url = 'https://files.seeusercontent.com/2026/11/10/x/a.webp';
    expect(normalizeImageHostUrl(url)).toBe(url);
  });

  it('非 http(s) 地址不动', () => {
    const url = 'data:image/png;base64,AAAA';
    expect(normalizeImageHostUrl(url)).toBe('');
  });

  it('无效地址返回空串', () => {
    expect(normalizeImageHostUrl('not-a-url')).toBe('');
  });
});
