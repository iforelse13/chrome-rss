// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { addFolder, db } from '@/lib/storage/db';
import { useAppStore } from './index';

/**
 * 侧栏的 folders 状态来自 store.loadFolders。
 *
 * 这里直接验证「嵌套文件夹能被加载进 store」——之前 loadFolders 用的是
 * getRootFolders，任何带 parentId 的文件夹都会被过滤掉，界面上就消失了。
 */
describe('useAppStore.loadFolders', () => {
  beforeEach(async () => {
    await db.folders.clear();
    useAppStore.setState({ folders: [] });
  });

  it('把嵌套文件夹也加载进 folders 状态', async () => {
    const parentId = await addFolder({ name: '父文件夹', order: 0, isExpanded: true });
    const childId = await addFolder({
      name: '子文件夹',
      parentId,
      order: 0,
      isExpanded: true,
    });

    await useAppStore.getState().loadFolders();

    const ids = useAppStore.getState().folders.map(folder => folder.id);
    expect(ids).toContain(parentId);
    expect(ids).toContain(childId);
  });
});
