// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { shouldAutoMarkRead } from './auto-read';

describe('shouldAutoMarkRead', () => {
  it('文章已在阈值上方时标记为已读', () => {
    expect(
      shouldAutoMarkRead({ itemTop: -50, itemBottom: 10, threshold: 100, isRead: false, alreadyMarked: false })
    ).toBe(true);
  });

  it('文章在阈值下方时不标记', () => {
    expect(
      shouldAutoMarkRead({ itemTop: 300, itemBottom: 360, threshold: 100, isRead: false, alreadyMarked: false })
    ).toBe(false);
  });

  it('已读的文章不再重复标记', () => {
    expect(
      shouldAutoMarkRead({ itemTop: -50, itemBottom: 10, threshold: 100, isRead: true, alreadyMarked: false })
    ).toBe(false);
  });

  it('本次渲染内已标记过的不重复标记', () => {
    expect(
      shouldAutoMarkRead({ itemTop: -50, itemBottom: 10, threshold: 100, isRead: false, alreadyMarked: true })
    ).toBe(false);
  });

  it('用户手动标为未读后，不应因为仍在阈值内而被立刻改回已读', () => {
    // 场景：文章在视口顶部（top < threshold），isRead 刚被用户改成 false
    // 此时必须允许「不标记」，否则用户的操作会被立即覆盖
    const result = shouldAutoMarkRead({
      itemTop: 10,
      itemBottom: 90,
      threshold: 100,
      isRead: false,
      alreadyMarked: true, // 本次挂载已经标记过一次，用户随后手动改回未读
    });
    expect(result).toBe(false);
  });

  it('阈值缺失（header 尚未挂载）时按 0 处理，顶端之外的项不标记', () => {
    expect(
      shouldAutoMarkRead({ itemTop: 50, itemBottom: 120, threshold: 0, isRead: false, alreadyMarked: false })
    ).toBe(false);
  });

  it('刚打开列表时，仍在可视区内的第一篇文章不应被标记', () => {
    // 第一篇文章紧贴工具栏下方：top 略大于 threshold，但整条仍在可视区
    expect(
      shouldAutoMarkRead({
        itemTop: 60,
        itemBottom: 140,
        threshold: 50,
        isRead: false,
        alreadyMarked: false,
      })
    ).toBe(false);
  });

  it('整条滚出阈值上方后才标记', () => {
    expect(
      shouldAutoMarkRead({
        itemTop: -120,
        itemBottom: -20,
        threshold: 50,
        isRead: false,
        alreadyMarked: false,
      })
    ).toBe(true);
  });

  it('只滚出一半（底边仍在阈值下方）不标记', () => {
    expect(
      shouldAutoMarkRead({
        itemTop: -80,
        itemBottom: 80,
        threshold: 50,
        isRead: false,
        alreadyMarked: false,
      })
    ).toBe(false);
  });
});
