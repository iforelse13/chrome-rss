/**
 * 「滚动标记为已读」的判定逻辑。
 *
 * 抽成纯函数是为了让这块容易出错的判定可被测试覆盖：它此前写在组件的
 * useEffect 里，依赖项不稳定导致用户手动改回未读后会被立刻改回已读。
 */

export interface AutoReadDecision {
  /** 列表项相对视口的顶边位置（getBoundingClientRect().top） */
  itemTop: number;
  /** 列表项相对视口的底边位置（getBoundingClientRect().bottom） */
  itemBottom: number;
  /** 视为「已滚过」的分界线，通常是列表头部工具栏的底边 */
  threshold: number;
  /** 这篇文章当前是否已读 */
  isRead: boolean;
  /** 本轮挂载/数据变化后是否已经自动标记过一次 */
  alreadyMarked: boolean;
}

/**
 * 是否应该把这篇自动标为已读。
 *
 * 三个条件缺一不可：
 * - 尚未标记过（避免同一轮重复触发）
 * - 当前未读
 * - 列表项已经滚到分界线之上
 */
export function shouldAutoMarkRead({
  itemTop,
  itemBottom,
  threshold,
  isRead,
  alreadyMarked,
}: AutoReadDecision): boolean {
  if (alreadyMarked) return false;
  if (isRead) return false;
  // 要求整条都滚出阈值上方，而不是仅仅顶边贴近阈值。
  // 只比较 itemTop 会让刚打开、仍在可视区内的第一篇文章被立刻标记。
  return itemBottom <= threshold && itemTop <= threshold;
}
