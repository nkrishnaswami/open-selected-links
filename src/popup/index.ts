import browser from 'webextension-polyfill';
import './index.css';
import { OSLSession, makeTabsForLinks } from '../common/extract-links.js'
import { loadSettings, InputType, SettingID, Settings } from '../common/settings.js'

let DisplayInfo = new Map<string, any>();
try {
  const infos: [any] = await (browser as any).system.display.getInfo();
  DisplayInfo = new Map(infos.map(info => [info.id, info]));
} catch {
  console.log('system.display.getInfo not available; multi-display disabled');
}

const showError = (title: string, subtitle?: string) => {
  document.getElementById('error')!.innerText = title;
  document.getElementById('error_sub')!.innerText = subtitle ?? '';
}

function getInput(id: string): HTMLInputElement {
  return document.getElementById(id)! as HTMLInputElement;
}

const applySettings = async () => {
  const settings = await loadSettings()
  console.log('settings', settings)
  const settingToInput: [keyof Settings, string][] = [
    [SettingID.UseNewWindow, 'new-window-checkbox'],
    [SettingID.NewTabGroupName, 'tab-group-name'],
    [SettingID.AutoDiscard, 'discard-tab-checkbox'],
    [SettingID.Deduplicate, 'deduplicate-links-checkbox'],
    [SettingID.Focus, 'focus-checkbox'],
    [SettingID.Incognito, 'incognito-checkbox'],
    [SettingID.PopupHideDuplicates, 'hide-duplicates-checkbox'],
    [SettingID.PopupMatchUrls, 'filter-urls-checkbox'],
  ];
  for (const [setting, id] of settingToInput) {
    const element = getInput(id)
    console.log('applySettings:', setting, settings[setting], element)
    if (element.type == InputType.Checkbox) {
      element.checked = settings[setting] as boolean;
    } else if (element.type == InputType.Text) {
      element.value = settings[setting] as string;
    }
  }
}

const URL_PARAMS = new URLSearchParams(window.location.search);
let currentWindowIsIncognito = false;

const getCurrentTabId = async (): Promise<{ id: number | undefined, incognito: boolean }> => {
  const tabId = URL_PARAMS.get("tab");
  if (tabId != null) {
    console.log('getCurrentTabId: using query tabId:', tabId)
    return { id: parseInt(tabId), incognito: false };
  }
  try {
    const [tab] = await browser.tabs.query({
      active: true,
      currentWindow: true,
    })
    console.log('getCurrentTabId: Getting current tab:', tab)
    return { id: tab.id, incognito: tab.incognito ?? false };
  } catch (e: any) {
    if (e instanceof TypeError) {
      const [tab] = await browser.tabs.query({
        active: true,
        currentWindow: true,
      })
      console.log('getCurrentTabId: Getting current tab:', tab)
      return { id: tab.id, incognito: tab.incognito ?? false };
    }
    throw e;
  }
}

const getAllTabGroups = async () => {
  try {
    return await browser.tabGroups.query({})
  } catch {
    return []
  }
}

const getCheckedUrls = (): string[] => {
  const inputs: NodeListOf<HTMLInputElement> = document.querySelectorAll('input[name="select-links"]:checked');
  const links: string[] = [];
  for (const elt of inputs) {
    links.push(elt.parentElement!.querySelector('a')!.href!);
  }
  return links;
}

const copyLinks = async (_event: Event) => {
  const links = getCheckedUrls();
  await navigator.clipboard.writeText(links.join('\n'));
  const button = document.getElementById('copy-button') as HTMLButtonElement;
  button.textContent = 'Copied!';
  setTimeout(() => { button.textContent = 'Copy'; }, 1500);
}

const openLinks = async (event: Event) => {
  console.log('openLinks: Button pressed! Form is', event)
  const form = (event.target! as HTMLButtonElement).parentElement
  console.log('openLinks: Form:', form)
  const links = getCheckedUrls();
  console.log('openLinks: Links:', links)
  const incognito = getInput('incognito-checkbox').checked;
  const options: {[key: string]: any} = {
    discard: getInput('discard-tab-checkbox').checked,
    deduplicate: getInput('deduplicate-links-checkbox').checked,
    incognito,
    isPopup: true,
  }
  const displayOption = (document.getElementById('display') as HTMLInputElement | undefined)?.value;
  if (displayOption) {
    options.display = DisplayInfo.get(displayOption);
    console.log('Requested display info', displayOption, options.display)
  }
  if (getInput('sxs-checkbox').checked && links.length >= 2) {
    // Multi-display support
    // Open the first link in a new lefthand window
    options.windowId = browser.windows.WINDOW_ID_NONE;
    options.focus = true;
    options.position = 'left';
    try {
      await makeTabsForLinks([links[0]], options)
    } catch (e: any) {
      showError('Unable to open links', e?.message ?? String(e))
      throw e
    }
    // Open the rest of the links in a a new righthand window
    // options.focus = false;
    options.windowId = browser.windows.WINDOW_ID_NONE;
    options.position = 'right';
    try {
      await makeTabsForLinks(links.slice(1), options)
    } catch (e: any) {
      showError('Unable to open links', e?.message ?? String(e))
      throw e
    }
  } else {
    options.windowId = (getInput('new-window-checkbox').checked || (incognito && !currentWindowIsIncognito))
      ? browser.windows.WINDOW_ID_NONE
      : browser.windows.WINDOW_ID_CURRENT;
    options.tabGroupName = getInput('tab-group-name').value || undefined;
    options.focus = getInput('focus-checkbox').checked;
    try {
      console.log('Making tabs with options:', options)
      await makeTabsForLinks(links, options)
    } catch (e: any) {
      showError('Unable to open links', e?.message ?? String(e))
      throw e
    }
  }
  window.close();
}

const addLinkCheckboxes = async (links: string[], labels: string[], session: OSLSession) => {
  // Set up the link selector inputs.
  const formElement: HTMLDivElement = document.getElementById('select-links-div')! as HTMLDivElement;
  const seen: Set<string> = new Set();
  for (let idx = 0; idx < links.length; ++idx) {
    const link = links[idx];
    const label = labels[idx];
    const duplicate = seen.has(link);
    seen.add(link);
    console.log('addLinkCheckboxes: Link is', link, 'and label is', label);

    const rowElement = document.createElement('div');
    rowElement.className = 'row';
    if (duplicate) {
      rowElement.classList.add('duplicate');
    }
    rowElement.addEventListener('mouseover', async () => {
      await session.highlight(idx);
    })
    rowElement.addEventListener('mouseout', async () => {
      await session.unhighlight();
    })
    rowElement.tabIndex = 0;
    formElement.appendChild(rowElement);

    const inputElement = document.createElement('input');
    inputElement.id = `input-${idx}`;
    inputElement.type = 'checkbox';
    inputElement.name = 'select-links';
    inputElement.value = link;
    rowElement.appendChild(inputElement);

    const labelElement = document.createElement('label');
    labelElement.htmlFor = inputElement.id;
    const anchorElement = document.createElement('a');
    anchorElement.href = link;
    anchorElement.title = link;
    const trimmedLabel = label.trim();
    anchorElement.textContent = trimmedLabel ? trimmedLabel : link
    labelElement.appendChild(anchorElement);
    rowElement.appendChild(labelElement);
  }
}

const renderForm = async function(links: string[], labels: string[], session: OSLSession) {
  if (browser.tabGroups === undefined) {
    console.log('renderForm: Tab groups not supported: hiding UI');
    document.getElementById('tab-group-ui')!.style.display = 'none';
  }
  if (links.length == 0) {
    showError('No links selected');
    const form: HTMLFormElement = document.querySelector('form[name="SelectLinks"]')! as HTMLFormElement;
    form.style.display = 'none';
    return;
  }
  await addLinkCheckboxes(links, labels, session);
  setupKeyboardNav(session);
}

// ArrowUp/ArrowDown move a roving focus across visible (non-filtered) rows;
// Space toggles the focused row's checkbox. Mirrors mouseover/mouseout's
// session.highlight()/unhighlight() calls for parity with hover.
const setupKeyboardNav = (session: OSLSession) => {
  const container = document.getElementById('select-links-div')!;

  const visibleRows = (): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>('div.row:not(.invisible)'));

  document.addEventListener('keydown', async (event) => {
    if (!container.isConnected) {
      // A stale listener from a previous render (e.g. a leftover popup
      // instance); the current render's own listener handles this event.
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== ' ') {
      return;
    }
    const currentRow = (document.activeElement as HTMLElement | null)?.closest?.('div.row') as HTMLElement | null;

    if (event.key === ' ') {
      // Only steal Space when a row (not e.g. the filter) has focus, so
      // typing a space into the filter keeps working normally.
      if (!currentRow) return;
      event.preventDefault();
      const checkbox = currentRow.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
      checkbox.checked = !checkbox.checked;
      return;
    }

    const rows = visibleRows();
    if (rows.length === 0) return;
    event.preventDefault();
    const currentIdx = currentRow ? rows.indexOf(currentRow) : -1;
    const nextIdx = event.key === 'ArrowDown'
      ? Math.min(currentIdx + 1, rows.length - 1)
      : Math.max(currentIdx - 1, 0);
    const target = rows[nextIdx];
    target.focus();
    const allRows = Array.from(container.querySelectorAll('div.row'));
    await session.highlight(allRows.indexOf(target));
  });

  container.addEventListener('focusout', async (event: FocusEvent) => {
    if (!container.contains(event.relatedTarget as Node)) {
      await session.unhighlight();
    }
  });
}

const highlightRegex = function(root: Element, regex: RegExp) {
  console.log('Matching', regex)
  const matches = Array.from((root.textContent ?? '').matchAll(regex)).reverse();
  console.log('Found', matches.length, 'matches');
  for (const matchItem of matches) {
    console.log(
      `Processing match "${matchItem[0]}" (${matchItem.index}:${matchItem.index + matchItem[0].length})`,
    );
    const match = matchItem[0];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);

    const startIndex = matchItem.index;
    const endIndex = startIndex + match.length;
    let curIndex = 0; // index into root.textContent

    let node = walker.firstChild() as Element;
    let nodeMatchStart = 0;
    // find the start of the match
    while (node && startIndex >= curIndex + node.nodeValue!.length) {
      curIndex += node.nodeValue!.length;
      node = walker.nextNode() as Element;
    }
    if (!node) {
      console.log('No match start');
      return;
    }
    // how far into the node value does the match start?
    nodeMatchStart = startIndex - curIndex;
    console.log(
      `Found match start ${startIndex} at ${curIndex}+${nodeMatchStart}: ${node.nodeValue!.slice(nodeMatchStart)}`,
    );

    // Highlight subspans till the end of the match
    while (node && curIndex < endIndex) {
      const text = node.nodeValue!;
      console.log(
        `Looking for match end ${endIndex} in node (${curIndex}, ${curIndex + text.length})`,
      );
      const replacements = [];
      if (nodeMatchStart > 0) {
        console.log('prefix text:', text.slice(0, nodeMatchStart));
        replacements.push(text.slice(0, nodeMatchStart));
      }
      const span = document.createElement('span');
      span.className = 'highlight';
      let nodeMatchEnd;
      if (curIndex + text.length > endIndex) {
        nodeMatchEnd = endIndex - curIndex;
      } else {
        nodeMatchEnd = text.length;
      }
      span.innerText = text.slice(nodeMatchStart, nodeMatchEnd);
      console.log('Content text:', nodeMatchStart, nodeMatchEnd, span.innerText);;
      replacements.push(span);
      if (nodeMatchEnd < text.length) {
        console.log('suffix text:', text.slice(nodeMatchEnd));
        replacements.push(text.slice(nodeMatchEnd));
      }
      console.log('Replacing', node, 'with', replacements);
      const nextNode = walker.nextNode();
      node.replaceWith(...replacements);
      curIndex += text.length;
      nodeMatchStart = 0;
      node = nextNode! as Element;
      console.log('Next node is', node?.nodeValue);
    }
  }
}

const clearHighlights = function(root: Element) {
  for (const element of root.querySelectorAll('span.highlight')) {
    element.replaceWith(element.textContent ?? '');
  }
}

const filterRows = function() {
  const filterInput = getInput('filter');
  const filterUrlsCheckbox = getInput('filter-urls-checkbox')!;
  const hideDuplicatesCheckbox = getInput('hide-duplicates-checkbox')!;

  let needle: RegExp;
  try {
    needle = new RegExp(filterInput.innerText, 'ig');
  } catch (e) {
    console.log('Invalid regex; keeping previous filter state:', e);
    return;
  }
  try {
    const filterUrls = filterUrlsCheckbox.checked;
    const hideDuplicates = hideDuplicatesCheckbox.checked;
    console.log(`re-filtering: filter is ${filterInput.innerText}, dedup=${hideDuplicates}`);

    const shouldShow = (row: Element) => {
      const isDuplicate = row.classList.contains('duplicate')
      const haystack = filterUrls
	? `${row.querySelector('a')?.href ?? ""} ${row.textContent ?? ""}`
	: row.textContent ?? '';
      const isMatch = haystack.match(needle);
      if (hideDuplicates) {
	return isMatch && !isDuplicate;
      }
      return isMatch;
    }

    for (const row of document.querySelectorAll('div.row')) {
      if (shouldShow(row)) {
	console.log('Showing');
	row.classList.remove('invisible');
      } else {
	console.log('Hiding');
	row.classList.add('invisible');
      }
    }
    clearHighlights(document.getElementById('select-links-div')!);
    if (filterInput.innerText.length != 0) {
      highlightRegex(document.getElementById('select-links-div')!, needle)
    }
  } catch (e: any) {
    console.log(e);
  }
};

// Elements that accept typed text: text-like <input>s, <textarea>, and
// contenteditable elements (the filter itself is one).
const NON_TEXT_INPUT_TYPES = new Set([
  'button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit',
]);
const isTextEntry = (target: EventTarget | null): boolean => {
  if (target instanceof HTMLInputElement) return !NON_TEXT_INPUT_TYPES.has(target.type);
  if (target instanceof HTMLTextAreaElement) return true;
  return target instanceof HTMLElement && target.isContentEditable;
};

const setupFilter = function() {
  const filterInput = document.getElementById('filter')!;
  const filterUrlsCheckbox = document.getElementById('filter-urls-checkbox')!;
  const hideDuplicatesCheckbox = document.getElementById('hide-duplicates-checkbox')!;

  filterInput.focus();
  filterInput.addEventListener('input', filterRows);
  filterUrlsCheckbox.addEventListener('change', filterRows);
  hideDuplicatesCheckbox.addEventListener('change', filterRows)
  filterInput.addEventListener('keypress', (event) => {
    if (event.which === 13) {
      event.preventDefault();
    }
  });
  document.body.addEventListener('keypress', (event) => {
    // Leave keystrokes alone when they're being typed into another text
    // field (e.g. the tab group name); otherwise focus jumps to the filter
    // after the first character and the rest of the text lands there.
    if (isTextEntry(event.target)) {
      return;
    }
    // Moving focus synchronously, while the native keypress is still
    // bubbling, is enough for the browser to insert the character being
    // typed into the (newly focused) filter itself — no redispatch needed.
    // (Redispatching the same event further throws: it's a DOM-spec
    // violation to dispatch an event that's already mid-dispatch,
    // regardless of which element originated it.)
    filterInput.focus();
  });
}

const toggleVisibleLinks = function(_event: Event) {
  for (const visibleLink of document.querySelectorAll(
    'div.row:not(.invisible) > input[name="select-links"]',
  ) as NodeListOf<HTMLInputElement>) {
    visibleLink.checked = !visibleLink.checked;
  }
}

const setupToggleButton = function() {
  const toggleElement = document.getElementById('toggle-button')!;
  toggleElement.addEventListener('click', toggleVisibleLinks);
}

const setupOpenButton = function() {
  const buttonElement = document.getElementById('open-button')!;
  console.log('Adding listener to', buttonElement);
  buttonElement.addEventListener('click', openLinks);
}

const setupCopyButton = function() {
  const buttonElement = document.getElementById('copy-button')!;
  buttonElement.addEventListener('click', copyLinks);
}

const setupTabGroupNameInput = async function() {
  const listElement = document.getElementById('tab-group-list')!;
  console.log('Adding tab groups to', listElement);
  const tabGroups = await getAllTabGroups();
  console.log('Tab groups are', tabGroups);
  for (const tabGroup of tabGroups) {
    const optionElement = document.createElement('option');
    optionElement.value = tabGroup.id.toString();
    optionElement.innerText = tabGroup.title ?? '';
    listElement.appendChild(optionElement);
  }
  console.log('Done');
}

const setupSxS = () => {
  const sxsCheckbox = getInput('sxs-checkbox');
  sxsCheckbox.addEventListener('change', (_event: Event) => {
    for (const id of ['new-window-checkbox', 'tab-group-name', 'focus-checkbox']) {
      const input = getInput(id);
      input.disabled = sxsCheckbox.checked;
    }
  });
}

const setupDisplay = () => {
  if (DisplayInfo.size > 1) {
    const sxsDisplay = getInput('display');
    sxsDisplay.parentElement!.classList.remove('invisible');
    sxsDisplay.disabled = false
    for (const [, display] of DisplayInfo) {
      const option = document.createElement('option') as HTMLOptionElement;
      option.value = display.id;
      option.textContent = display.name;
      sxsDisplay.appendChild(option)
    }
  }
}

const setupIncognito = async () => {
  const cb = getInput('incognito-checkbox');
  try {
    const allowed = await browser.extension.isAllowedIncognitoAccess();
    if (!allowed) {
      cb.disabled = true;
      cb.checked = false;
      (document.getElementById('incognito-note') as HTMLElement).style.display = '';
      return;
    }
  } catch {
    // Firefox: always allowed, API may behave differently
  }
  // Pre-check when already in an incognito window so new windows inherit privacy.
  // The user can uncheck to explicitly open in a regular window.
  if (currentWindowIsIncognito) {
    cb.checked = true;
  }
}

const setupHamburger = () => {
  const hamburger = document.getElementById('hamburger')!;
  const hamburgerCaption = document.getElementById('hamburger-caption')!
  const config = document.getElementById('config-container')!;
  hamburger.addEventListener('click', (_event: Event) => {
    if (hamburger.classList.contains('hamburger-closed')) {
      hamburgerCaption.textContent = 'Tap hamburger to hide options'
      hamburger.classList.remove('hamburger-closed')
      config.classList.remove('config-closed');
    } else {
      hamburgerCaption.textContent = 'Tap hamburger to show options'
      hamburger.classList.add('hamburger-closed')
      config.classList.add('config-closed');
    }
  })
}

// Filling in form
const main = async () => {
  showError('', '');
  const err = { msg: 'Internal error', sub: '' };
  try {
    await applySettings();

    err.msg = 'Unable to get tab ID'
    err.sub = ''
    const { id: tabId, incognito: tabIncognito } = await getCurrentTabId();
    currentWindowIsIncognito = tabIncognito;
    if (tabId == undefined) {
      throw Error('Failed to get current tab')
    }

    err.msg = 'Permissions problem';
    err.sub = 'These can be transient; try again soon';
    const session = new OSLSession(tabId);

    err.msg = 'Error retrieving links';
    err.sub = '';
    console.log('main: Getting links for tabId', tabId);
    const { links, labels } = await session.getLinksAndLabels();
    console.log('main: Links are', links, 'and labels are', labels);

    err.msg = 'Unknown error';
    err.sub = '';
    setupFilter();
    setupToggleButton();
    setupOpenButton();
    setupCopyButton();
    setupSxS();
    setupDisplay();
    await setupIncognito();
    setupHamburger();
    await setupTabGroupNameInput();
    renderForm(links, labels, session);
  } catch (e) {
    showError(err.msg, err.sub);
    throw e
  }
}

await main();
