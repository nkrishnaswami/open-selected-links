import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildPermissiveExtension, startTestServer, type TestServer } from './e2e-helpers';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Extension ID is stable because manifest.json includes a fixed public key;
// it's unaffected by copying the build to a temp dir with host_permissions added.
const CHROME_EXTENSION_ID = 'hcihcignkpajeehfnomlncinacagapdf';

const TEST_PAGE_HTML = `<!DOCTYPE html>
<html><body>
<p id="content">Check out <a href="https://example.com/first">first item</a> and
<a href="https://example.com/second">last item</a></p>
</body></html>`;

let extensionPath: string;
let context: BrowserContext;
let server: TestServer;

test.beforeAll(() => {
  extensionPath = buildPermissiveExtension(path.resolve(__dirname, '../build'));
});

test.beforeEach(async () => {
  server = await startTestServer(TEST_PAGE_HTML);
  context = await chromium.launchPersistentContext('', {
    headless: false,
    executablePath: (test.info().project.use as any).executablePath,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      '--no-sandbox',
    ],
  });
  if (context.serviceWorkers().length === 0) {
    await context.waitForEvent('serviceworker');
  }
});

test.afterEach(async () => {
  await context.close();
  server.close();
});

// Opens the popup pointed at the given tab (via the `?tab=` query param the
// popup supports for tests) and waits for link rows to render.
async function openPopupForTab(tabId: number): Promise<Page> {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${CHROME_EXTENSION_ID}/html/popup.html?tab=${tabId}`);
  await popup.waitForLoadState('domcontentloaded');
  await popup.waitForFunction(() => document.getElementById('open-button') !== null);
  await popup.waitForFunction(() => document.querySelectorAll('div.row').length > 0, { timeout: 5000 });
  return popup;
}

async function getTestPageTabId(): Promise<number> {
  const worker = context.serviceWorkers()[0];
  return await worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((t) => t.url && t.url.startsWith('http'));
    return t!.id!;
  });
}

async function selectTestPageContent(page: Page): Promise<void> {
  await page.evaluate(() => {
    const el = document.getElementById('content')!;
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
}

test('filtering does not crash when a match ends at the very end of the link list', async () => {
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  const pageErrors: string[] = [];
  popup.on('pageerror', (err) => pageErrors.push(String(err)));

  // "last item" is the very last text in #select-links-div; matching "item" here
  // (and again earlier in "first item") reproduces the reverse-order highlightRegex
  // crash: the end-of-text match is processed first and used to throw on
  // node.nodeValue when walker.nextNode() returns null, aborting the earlier match.
  await popup.evaluate(() => {
    const el = document.getElementById('filter')!;
    el.innerText = 'item';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await popup.waitForTimeout(300);

  expect(pageErrors).toEqual([]);
  await expect(popup.locator('#select-links-div span.highlight')).toHaveCount(2);
});

test('typing while focus is elsewhere redirects into the filter without throwing', async () => {
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  const pageErrors: string[] = [];
  popup.on('pageerror', (err) => pageErrors.push(String(err)));

  await popup.click('#toggle-button'); // focus something that is NOT the filter
  await popup.keyboard.press('x');
  await popup.waitForTimeout(200);

  expect(pageErrors).toEqual([]);
  await expect(popup.locator('#filter')).toBeFocused();
  expect(await popup.locator('#filter').textContent()).toBe('x');
});

test('typing directly into the already-focused filter does not throw', async () => {
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  const pageErrors: string[] = [];
  popup.on('pageerror', (err) => pageErrors.push(String(err)));

  await popup.click('#filter');
  await popup.keyboard.type('Article');
  await popup.waitForTimeout(200);

  expect(pageErrors).toEqual([]);
  expect(await popup.locator('#filter').textContent()).toBe('Article');
});

test('a real Chrome error opening links shows a friendly title with the error as subtitle', async () => {
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  await popup.locator('input[name="select-links"]').first().check();
  // A numeric tab-group id that doesn't exist makes the real
  // browser.tabs.group() call reject (groupTabs doesn't catch it).
  await popup.fill('#tab-group-name', '999999999');
  await popup.click('#open-button');
  await popup.waitForTimeout(500);

  await expect(popup.locator('#error')).toHaveText('Unable to open links');
  const subtitle = await popup.locator('#error_sub').textContent();
  expect(subtitle).toBeTruthy();
  // The popup stays open on error instead of calling window.close().
  expect(popup.isClosed()).toBe(false);
});

test('keyboard navigation: ArrowDown/Space select a link without a mouse', async () => {
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  await popup.keyboard.press('ArrowDown'); // focuses the first row
  await popup.keyboard.press('ArrowDown'); // focuses the second row
  await popup.keyboard.press(' '); // toggles the second row's checkbox

  const rows = popup.locator('div.row');
  await expect(rows.nth(1)).toBeFocused();
  await expect(rows.nth(1).locator('input[type="checkbox"]')).toBeChecked();
  await expect(rows.nth(0).locator('input[type="checkbox"]')).not.toBeChecked();
});

const AREA_AND_FORMACTION_HTML = `<!DOCTYPE html>
<html><body>
<div id="content">
  <img src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBTAA7"
       usemap="#planmap" width="10" height="10">
  <map name="planmap">
    <area shape="rect" coords="0,0,10,10" href="https://example.com/room-one" alt="Room One">
  </map>
  <form>
    <button formaction="https://example.com/submit-link">Submit Link</button>
  </form>
</div>
</body></html>`;

test('extracts links from image-map areas and formaction buttons', async () => {
  const areaServer = await startTestServer(AREA_AND_FORMACTION_HTML);
  try {
    const page = await context.newPage();
    await page.goto(areaServer.url);
    await selectTestPageContent(page);
    const tabId = await getTestPageTabId();
    const popup = await openPopupForTab(tabId);

    const links = await popup.locator('#select-links-div a').evaluateAll(
      (anchors) => anchors.map((a) => (a as HTMLAnchorElement).href),
    );
    const labels = await popup.locator('#select-links-div a').allTextContents();

    expect(links).toEqual([
      'https://example.com/room-one',
      'https://example.com/submit-link',
    ]);
    expect(labels).toEqual(['Room One', 'Submit Link']);
  } finally {
    areaServer.close();
  }
});

// Links to the local test server itself (which answers every path with the
// same page), so the opened tabs fall under the test build's 127.0.0.1 host
// permission. Without the `tabs` permission, which the extension doesn't
// have, Chrome hides the URL of any tab outside its host permissions.
const LOCAL_LINKS_HTML = `<!DOCTYPE html>
<html><body>
<p id="content">Read <a href="/first">first item</a> and <a href="/second">last item</a></p>
</body></html>`;

// Returns the open tabs whose URL (or pending URL, for tabs still loading)
// is one of `urls`.
async function tabsFor(urls: string[]): Promise<{ url: string; windowId: number; groupId: number }[]> {
  const worker = context.serviceWorkers()[0];
  return await worker.evaluate(async (urls) => {
    const tabs = await chrome.tabs.query({});
    return tabs
      .map((t) => ({ url: (t.pendingUrl || t.url)!, windowId: t.windowId, groupId: t.groupId }))
      .filter((t) => urls.includes(t.url));
  }, urls);
}

test('Open puts the checked links in a new, named tab group in the current window', async () => {
  const linkServer = await startTestServer(LOCAL_LINKS_HTML);
  try {
    const targets = [`${linkServer.url}first`, `${linkServer.url}second`];
    const page = await context.newPage();
    await page.goto(linkServer.url);
    await selectTestPageContent(page);
    const tabId = await getTestPageTabId();
    const popup = await openPopupForTab(tabId);
    const popupWindowId = await popup.evaluate(async () => (await chrome.windows.getCurrent()).id);

    await popup.locator('#new-window-checkbox').uncheck();
    await popup.fill('#tab-group-name', 'Reading');
    for (const cb of await popup.locator('input[name="select-links"]').all()) {
      await cb.check();
    }
    await popup.click('#open-button');

    await expect.poll(async () => (await tabsFor(targets)).map((t) => t.url).sort()).toEqual(targets);
    const opened = await tabsFor(targets);
    expect(opened.every((t) => t.windowId === popupWindowId)).toBe(true);

    const worker = context.serviceWorkers()[0];
    const groups = await worker.evaluate(async () =>
      (await chrome.tabGroups.query({ title: 'Reading' })).map((g) => g.id));
    expect(groups).toHaveLength(1);
    expect(opened.every((t) => t.groupId === groups[0])).toBe(true);
  } finally {
    linkServer.close();
  }
});

test('Open with "new window" checked puts only the checked links in a new window', async () => {
  const linkServer = await startTestServer(LOCAL_LINKS_HTML);
  try {
    const targets = [`${linkServer.url}first`, `${linkServer.url}second`];
    const page = await context.newPage();
    await page.goto(linkServer.url);
    await selectTestPageContent(page);
    const tabId = await getTestPageTabId();
    const popup = await openPopupForTab(tabId);
    const popupWindowId = await popup.evaluate(async () => (await chrome.windows.getCurrent()).id);

    await popup.locator('#new-window-checkbox').check();
    await popup.locator('input[name="select-links"]').nth(1).check(); // only "second"
    await popup.click('#open-button');

    await expect.poll(async () => (await tabsFor(targets)).map((t) => t.url)).toEqual([targets[1]]);
    const [opened] = await tabsFor(targets);
    expect(opened.windowId).not.toBe(popupWindowId);
  } finally {
    linkServer.close();
  }
});

test('hovering a link row highlights that link on the page, and leaving clears it', async () => {
  // Known bug: SelectionLinkExtractor.processFragment collects anchors from
  // range.cloneContents(), so the content script highlights detached clones
  // instead of the page's own links. Remove this once that's fixed —
  // Playwright reports an expected-to-fail test that passes as a failure.
  test.fail();
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  const first = page.locator('a[href="https://example.com/first"]');
  const second = page.locator('a[href="https://example.com/second"]');

  await popup.locator('div.row').nth(1).hover();
  await expect(second).toHaveClass(/open_selected_links_highlight/);
  await expect(first).not.toHaveClass(/open_selected_links_highlight/);

  await popup.locator('div.row').nth(0).hover();
  await expect(first).toHaveClass(/open_selected_links_highlight/);
  await expect(second).not.toHaveClass(/open_selected_links_highlight/);

  await popup.locator('#open-button').hover(); // off the rows
  await expect(page.locator('a.open_selected_links_highlight')).toHaveCount(0);
});

// Regression guard for the body keypress redirect into the filter: keys typed
// into another text field must stay there. (Firefox currently fails this —
// see the matching test.fail() in test/e2e-firefox.test.ts.)
test('typing a tab group name keeps every character in the name box', async () => {
  const page = await context.newPage();
  await page.goto(server.url);
  await selectTestPageContent(page);
  const tabId = await getTestPageTabId();
  const popup = await openPopupForTab(tabId);

  await popup.click('#tab-group-name');
  await popup.keyboard.type('Reading');

  await expect(popup.locator('#tab-group-name')).toHaveValue('Reading');
  await expect(popup.locator('#filter')).toHaveText('');
});
