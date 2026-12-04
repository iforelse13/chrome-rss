// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const { showDownloadToast, resetDownloadToastState } = await import('./download-toast');

describe('showDownloadToast', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetDownloadToastState();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('调用后会在页面上插入可见的提示元素', () => {
    showDownloadToast('已开始下载：某番 - 01.torrent');

    const toast = document.querySelector('[data-download-toast]');
    expect(toast).not.toBeNull();
    expect(toast?.textContent).toContain('已开始下载');
  });

  it('提示包含传入的文案', () => {
    showDownloadToast('下载失败');

    expect(document.querySelector('[data-download-toast]')?.textContent).toContain('下载失败');
  });

  it('同一条提示重复触发不会堆叠出多个元素', () => {
    showDownloadToast('已开始下载');
    showDownloadToast('已开始下载');

    expect(document.querySelectorAll('[data-download-toast]').length).toBe(1);
  });

  it('超时后自动移除提示', () => {
    showDownloadToast('已开始下载', 1500);

    expect(document.querySelector('[data-download-toast]')).not.toBeNull();
    vi.advanceTimersByTime(1600);
    expect(document.querySelector('[data-download-toast]')).toBeNull();
  });

  it('空文案不抛错', () => {
    expect(() => showDownloadToast('')).not.toThrow();
  });
});
