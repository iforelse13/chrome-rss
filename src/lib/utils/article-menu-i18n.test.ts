import { describe, expect, it } from 'vitest';
import en from '@/lib/i18n/en.json';
import zh from '@/lib/i18n/zh.json';
import { buildArticleMenuItems } from './article-menu';

type Translations = Record<string, unknown>;

function lookup(source: Translations, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => {
    if (node && typeof node === 'object' && part in (node as Translations)) {
      return (node as Translations)[part];
    }
    return undefined;
  }, source);
}

function collectMenuKeys(): string[] {
  const keys = buildArticleMenuItems({ isRead: false, isStarred: false, link: 'https://a.test' })
    .map(item => item.labelKey);

  // 复制成功时替换文案用的 key 不在菜单项数组里，单独补上
  keys.push('articleList.contextCopied');
  keys.push('articleList.contextMenu');

  return keys;
}

describe('文章右键菜单的 i18n 覆盖', () => {
  it.each([
    ['zh', zh as Translations],
    ['en', en as Translations],
  ])('%s 里每个菜单 key 都有非空文案', (_lang, translations) => {
    for (const key of collectMenuKeys()) {
      const value = lookup(translations, key);
      expect(typeof value, `缺少翻译：${key}`).toBe('string');
      expect((value as string).trim(), `翻译为空：${key}`).not.toBe('');
    }
  });

  it('中英文的 articleList 分组 key 集合一致，避免只改一侧', () => {
    const zhKeys = Object.keys((zh as Translations).articleList as Translations).sort();
    const enKeys = Object.keys((en as Translations).articleList as Translations).sort();

    expect(zhKeys).toEqual(enKeys);
  });
});
