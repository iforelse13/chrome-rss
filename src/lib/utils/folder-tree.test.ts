import { describe, expect, it } from 'vitest';
import { buildFolderTree, folderPath } from './folder-tree';
import type { Folder } from '@/types';

function folder(id: string, name: string, parentId?: string, order = 0): Folder {
  return {
    id,
    name,
    parentId,
    order,
    isExpanded: true,
    createdAt: 0,
    updatedAt: 0,
  };
}

describe('buildFolderTree', () => {
  it('扁平列表只有顶层时，按 order 排序', () => {
    const tree = buildFolderTree([
      folder('b', 'B', undefined, 2),
      folder('a', 'A', undefined, 1),
    ]);

    expect(tree.map(n => n.folder.id)).toEqual(['a', 'b']);
  });

  it('两层嵌套，子节点挂在正确的父级下', () => {
    const tree = buildFolderTree([
      folder('p', '外层', undefined, 0),
      folder('c1', '内层1', 'p', 0),
      folder('c2', '内层2', 'p', 1),
    ]);

    expect(tree).toHaveLength(1);
    expect(tree[0].folder.id).toBe('p');
    expect(tree[0].children.map(n => n.folder.id)).toEqual(['c1', 'c2']);
  });

  it('三层嵌套保持结构', () => {
    const tree = buildFolderTree([
      folder('l1', 'L1'),
      folder('l2', 'L2', 'l1'),
      folder('l3', 'L3', 'l2'),
    ]);

    expect(tree[0].children[0].children[0].folder.id).toBe('l3');
  });

  it('父级不存在的孤儿节点上提到顶层，不丢失', () => {
    const tree = buildFolderTree([folder('orphan', '孤儿', 'missing')]);

    expect(tree).toHaveLength(1);
    expect(tree[0].folder.id).toBe('orphan');
  });

  it('环形引用不会无限递归', () => {
    const tree = buildFolderTree([
      folder('a', 'A', 'b'),
      folder('b', 'B', 'a'),
    ]);

    // 两者互为父级，总得有一个浮到顶层；关键是能正常返回
    const ids: string[] = [];
    const walk = (nodes: ReturnType<typeof buildFolderTree>) => {
      for (const node of nodes) {
        ids.push(node.folder.id);
        walk(node.children);
      }
    };
    walk(tree);
    expect(ids.sort()).toEqual(['a', 'b']);
  });

  it('空列表返回空数组', () => {
    expect(buildFolderTree([])).toEqual([]);
  });

  it('同级按 order 排，order 相同保持输入顺序', () => {
    const tree = buildFolderTree([
      folder('a', 'A', undefined, 1),
      folder('b', 'B', undefined, 1),
    ]);

    expect(tree.map(n => n.folder.id)).toEqual(['a', 'b']);
  });
});

describe('folderPath', () => {
  it('单层返回自身名称', () => {
    expect(folderPath([folder('a', '番剧')], 'a')).toBe('番剧');
  });

  it('两层用 / 连接', () => {
    const folders = [folder('a', '2026 年番剧'), folder('b', '新番 7 月', 'a')];
    expect(folderPath(folders, 'b')).toBe('2026 年番剧 / 新番 7 月');
  });

  it('三层路径完整', () => {
    const folders = [
      folder('a', 'L1'),
      folder('b', 'L2', 'a'),
      folder('c', 'L3', 'b'),
    ];
    expect(folderPath(folders, 'c')).toBe('L1 / L2 / L3');
  });

  it('找不到时返回空串', () => {
    expect(folderPath([], 'missing')).toBe('');
  });

  it('环形引用不卡死', () => {
    const folders = [folder('a', 'A', 'b'), folder('b', 'B', 'a')];
    expect(() => folderPath(folders, 'a')).not.toThrow();
  });
});
