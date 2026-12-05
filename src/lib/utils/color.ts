/** 侧栏条目可选底色：浅色系，保证文字可读 */
export const ITEM_BACKGROUND_COLORS = [
  '#fef2f2',
  '#fff7ed',
  '#fefce8',
  '#f0fdf4',
  '#eff6ff',
  '#faf5ff',
  '#fdf2f8',
  '#f3f4f6',
  '#e5e7eb',
] as const;

/** 根据底色计算可读的文字颜色（浅底用深字，深底用白字） */
export function readableTextColor(background: string | undefined): string | undefined {
  if (!background) return undefined;
  const hex = background.trim().replace(/^#/, '');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return undefined;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? '#1f2937' : '#f9fafb';
}
