// background.test.ts — tests for the service worker in src/background/index.ts:
// context-menu registration, menu clicks, keyboard commands, and copy.
//
// The module registers its listeners at import time, so each test re-imports
// it (vi.resetModules) and pulls the registered handlers off the mocks.

import { beforeEach, describe, expect, test, vi } from 'vitest';

const LINKS = ['http://a.example/', 'http://b.example/'];

type MenuHandler = (info: any, tab: any) => Promise<void>;
type CommandHandler = (command: string) => Promise<void>;

let onMenuClick: MenuHandler;
let onCommand: CommandHandler;

const setSettings = (overrides: Record<string, unknown> = {}) => {
  browser.storage.local.get.mockResolvedValue({
    settings: {
      use_new_window: true,
      new_tab_group_name: '',
      auto_discard: false,
      deduplicate: true,
      focus: false,
      incognito: false,
      popup_hide_duplicates: false,
      popup_match_urls: false,
      ...overrides,
    },
  });
};

const setLinks = (links: string[]) => {
  browser.tabs.sendMessage.mockImplementation(async (_tabId: number, msg: any) => {
    if (msg.id === 'ping') return 'ack';
    if (msg.id === 'get_links') return { links, labels: links.map(() => '') };
  });
};

const regularTab = { id: 7, incognito: false };

beforeEach(async () => {
  vi.clearAllMocks();
  vi.resetModules();
  setSettings();
  setLinks(LINKS);
  browser.windows.create.mockResolvedValue({ id: 100, tabs: [{ id: 1 }, { id: 2 }] });
  let nextTabId = 10;
  browser.tabs.create.mockImplementation(async () => ({ id: nextTabId++ }));
  browser.tabs.group.mockResolvedValue(55);
  browser.tabGroups.update.mockResolvedValue({});
  browser.tabs.update.mockResolvedValue({});
  browser.scripting.executeScript.mockResolvedValue(undefined);

  await import('../src/background/index.ts');
  onMenuClick = browser.contextMenus.onClicked.addListener.mock.calls.at(-1)[0];
  onCommand = browser.commands.onCommand.addListener.mock.calls.at(-1)[0];
});

describe('setup', () => {
  test('clears stale menu items, then registers all four selection menu items', () => {
    expect(browser.contextMenus.removeAll).toHaveBeenCalled();
    const created = browser.contextMenus.create.mock.calls.map((c: any[]) => c[0]);
    expect(created.map((c: any) => c.id)).toEqual([
      'open-selected-links-cur-window',
      'open-selected-links-new-window',
      'open-selected-links-new-tab-group',
      'open-selected-links-copy',
    ]);
    for (const item of created) {
      expect(item.contexts).toEqual(['selection']);
    }
  });
});

describe('context menu clicks', () => {
  test('"current window" opens one tab per link in the current window', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, regularTab);
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(browser.tabs.create.mock.calls.map((c: any[]) => c[0])).toEqual([
      { url: LINKS[0], windowId: browser.windows.WINDOW_ID_CURRENT, active: false },
      { url: LINKS[1], windowId: browser.windows.WINDOW_ID_CURRENT, active: false },
    ]);
  });

  test('"new window" opens all links in one new window', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-new-window' }, regularTab);
    expect(browser.tabs.create).not.toHaveBeenCalled();
    expect(browser.windows.create).toHaveBeenCalledTimes(1);
    expect(browser.windows.create.mock.calls[0][0]).toMatchObject({ url: LINKS, incognito: false });
  });

  test('"new tab group" groups the new tabs under the default name', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-new-tab-group' }, regularTab);
    expect(browser.tabs.group).toHaveBeenCalledWith({
      tabIds: [10, 11],
      createProperties: { windowId: browser.windows.WINDOW_ID_CURRENT },
    });
    expect(browser.tabGroups.update).toHaveBeenCalledWith(55, { title: 'New Tab Group' });
  });

  test('"new tab group" uses the configured group name when set', async () => {
    setSettings({ new_tab_group_name: 'Reading' });
    await onMenuClick({ menuItemId: 'open-selected-links-new-tab-group' }, regularTab);
    expect(browser.tabGroups.update).toHaveBeenCalledWith(55, { title: 'Reading' });
  });

  test('"copy" writes the links to the page clipboard and opens nothing', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-copy' }, regularTab);
    expect(browser.scripting.executeScript).toHaveBeenCalledWith(
      expect.objectContaining({ target: { tabId: 7 }, args: [LINKS] }),
    );
    expect(browser.tabs.create).not.toHaveBeenCalled();
    expect(browser.windows.create).not.toHaveBeenCalled();
  });

  test('asks the frame the selection was made in for its links', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window', frameId: 3 }, regularTab);
    expect(browser.tabs.sendMessage).toHaveBeenCalledWith(7, { id: 'get_links' }, { frameId: 3 });
  });

  test('deduplicates links when the setting is on', async () => {
    setLinks([LINKS[0], LINKS[0], LINKS[1]]);
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, regularTab);
    expect(browser.tabs.create).toHaveBeenCalledTimes(2);
  });

  test('keeps duplicate links when the setting is off', async () => {
    setSettings({ deduplicate: false });
    setLinks([LINKS[0], LINKS[0], LINKS[1]]);
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, regularTab);
    expect(browser.tabs.create).toHaveBeenCalledTimes(3);
  });

  test('focus setting activates the first opened tab', async () => {
    setSettings({ focus: true });
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, regularTab);
    expect(browser.tabs.update).toHaveBeenCalledWith(10, { active: true });
  });

  test('ignores menu items that are not ours', async () => {
    await onMenuClick({ menuItemId: 'someone-elses-item' }, regularTab);
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  });

  test('ignores clicks with no tab', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, undefined);
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  });

  test('ignores tabs with no id', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, { incognito: false });
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
    expect(browser.tabs.create).not.toHaveBeenCalled();
  });
});

describe('incognito', () => {
  test('incognito setting from a regular tab: "current window" opens a new incognito window', async () => {
    setSettings({ incognito: true });
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, regularTab);
    expect(browser.tabs.create).not.toHaveBeenCalled();
    expect(browser.windows.create.mock.calls[0][0]).toMatchObject({ url: LINKS, incognito: true });
  });

  test('from an incognito tab: "current window" stays in that window', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-cur-window' }, { id: 7, incognito: true });
    expect(browser.windows.create).not.toHaveBeenCalled();
    expect(browser.tabs.create).toHaveBeenCalledTimes(2);
  });

  test('from an incognito tab: "new window" opens an incognito window even with the setting off', async () => {
    await onMenuClick({ menuItemId: 'open-selected-links-new-window' }, { id: 7, incognito: true });
    expect(browser.windows.create.mock.calls[0][0]).toMatchObject({ incognito: true });
  });
});

describe('keyboard commands', () => {
  test.each([
    ['osl_in_tabs', 'tabs'],
    ['osl_in_window', 'window'],
    ['osl_in_tab_group', 'group'],
    ['osl_copy', 'copy'],
  ])('%s acts on the active tab', async (command, expected) => {
    browser.tabs.query.mockResolvedValue([regularTab]);
    await onCommand(command);
    expect(browser.tabs.query).toHaveBeenCalledWith({ active: true, currentWindow: true });
    switch (expected) {
      case 'tabs':
        expect(browser.tabs.create).toHaveBeenCalledTimes(2);
        break;
      case 'window':
        expect(browser.windows.create).toHaveBeenCalledTimes(1);
        break;
      case 'group':
        expect(browser.tabs.group).toHaveBeenCalled();
        break;
      case 'copy':
        expect(browser.scripting.executeScript).toHaveBeenCalledWith(
          expect.objectContaining({ args: [LINKS] }),
        );
        break;
    }
  });

  test('unknown commands are ignored without querying tabs', async () => {
    await onCommand('not_ours');
    expect(browser.tabs.query).not.toHaveBeenCalled();
  });

  test('does nothing when there is no active tab', async () => {
    browser.tabs.query.mockResolvedValue([]);
    await onCommand('osl_in_tabs');
    expect(browser.tabs.sendMessage).not.toHaveBeenCalled();
  });
});
