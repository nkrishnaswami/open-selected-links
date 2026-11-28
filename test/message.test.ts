// message.test.ts — the content script's message handler
// (src/contentScript/message.ts): ping, get_links, and highlighting.

import { beforeEach, describe, expect, test, vi } from 'vitest';

const OWN = { id: browser.runtime.id };
let handleMessage: typeof import('../src/contentScript/message').handleMessage;
let invalidateExtractor: typeof import('../src/contentScript/message').invalidateExtractor;

const send = (msg: { id: string, index?: number }, sender: { id?: string } = OWN) => {
  const sendResponse = vi.fn();
  handleMessage(msg, sender as any, sendResponse);
  return sendResponse;
};

const selectContent = () => {
  const range = document.createRange();
  range.selectNodeContents(document.getElementById('content')!);
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
};

beforeEach(async () => {
  vi.resetModules();
  window.location.href = 'http://localhost/';
  document.body.innerHTML = `<p id="content">
    <a id="first" href="http://localhost/first">first</a> and
    <a id="second" href="http://localhost/second">second</a></p>`;
  ({ handleMessage, invalidateExtractor } = await import('../src/contentScript/message'));
});

describe('handleMessage', () => {
  test('answers ping with ack', () => {
    expect(send({ id: 'ping' })).toHaveBeenCalledWith('ack');
  });

  test('ignores messages from other extensions', () => {
    expect(send({ id: 'ping' }, { id: 'someone-else' })).not.toHaveBeenCalled();
  });

  test('get_links returns the selected links and labels', () => {
    selectContent();
    expect(send({ id: 'get_links' })).toHaveBeenCalledWith({
      links: ['http://localhost/first', 'http://localhost/second'],
      labels: ['first', 'second'],
    });
  });

  test('set_highlight marks the page link at that index, and only that one', () => {
    selectContent();
    send({ id: 'get_links' });

    send({ id: 'set_highlight', index: 1 });
    expect(document.getElementById('second')!.classList).toContain('open_selected_links_highlight');
    expect(document.getElementById('first')!.classList).not.toContain('open_selected_links_highlight');

    send({ id: 'set_highlight', index: 0 });
    expect(document.getElementById('first')!.classList).toContain('open_selected_links_highlight');
    expect(document.getElementById('second')!.classList).not.toContain('open_selected_links_highlight');
  });

  test('clear_highlights removes every highlight', () => {
    selectContent();
    send({ id: 'get_links' });
    send({ id: 'set_highlight', index: 1 });

    expect(send({ id: 'clear_highlights' })).toHaveBeenCalled();
    expect(document.querySelectorAll('.open_selected_links_highlight')).toHaveLength(0);
  });

  test('set_highlight ignores out-of-range indexes', () => {
    selectContent();
    send({ id: 'get_links' });
    expect(send({ id: 'set_highlight', index: 2 })).not.toHaveBeenCalled();
    expect(send({ id: 'set_highlight', index: -1 })).not.toHaveBeenCalled();
  });

  test('set_highlight does nothing once the selection has changed', () => {
    selectContent();
    send({ id: 'get_links' });
    invalidateExtractor();
    expect(send({ id: 'set_highlight', index: 0 })).not.toHaveBeenCalled();
    expect(document.querySelectorAll('.open_selected_links_highlight')).toHaveLength(0);
  });
});
