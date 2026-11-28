# Next version
# Version 1.8.9
* Fix hovering (or arrowing to) a link in the popup not highlighting it on
  the page (#40)
  * The content script recorded the links it found from a *copy* of the
    selection (`Range.cloneContents()`), so the highlight was applied to
    detached copies the user never sees; it only worked when the whole
    selection was inside a single link
  * It now records the page's own link elements, while still labelling a
    partly selected link with just its selected text
* Fix typing a new tab group name in the popup on Firefox (#40)
  * The "type anywhere to jump into the filter" handler also caught
    keystrokes typed into the tab group name box, so after the first
    character focus jumped to the filter and the rest of the name went
    there instead
  * The handler now leaves keystrokes in text fields alone
* Expand test coverage (#40)
  * Unit tests for the background service worker: context-menu
    registration, every menu item and keyboard command, copy, frame
    targeting, deduplication, focus, and incognito window selection
  * Chrome and Firefox e2e tests for opening links into a named tab group
    and into a new window, hover highlighting, and typing a tab group name
  * Run the Chrome e2e suite in CI under `xvfb-run`
# Version 1.8.8
* Fix shadow-root behavior and fall back to aria-label as well as title and
  alt text when link text content not available. (#39)
# Version 1.8.7
* Fix links silently not opening on a freshly loaded page (#38)
  * The injected content script is a lightweight loader that kicks off an
    async import of the real module and returns immediately, so its message
    listener could still be registering when the next request went out
  * `setup()` only waited a fixed 10ms after reinjection before proceeding,
    and the popup called it a second, redundant time on top of that, doubling
    the race window; when the module wasn't ready in time the request failed
    with "Could not establish connection" and the action silently did nothing
  * `setup()` now polls until the content script actually responds instead of
    guessing a delay
  * Fixes #37
* Fix a crash in the popup's link filter when a regex match ended at the very
  last character of the link list
  * `highlightRegex` dereferenced a possibly-null `TreeWalker` node after
    walking off the end of the text, throwing and aborting highlighting of
    any earlier matches in the same filter pass
  * Also fixes a related off-by-one that could wrap a spurious empty
    highlight span around the start of the next text node when a match
    landed exactly on a node boundary
* Fix a console error on every keystroke in the popup
  * The "type anywhere to jump into the filter" handler redispatched the
    same (already-dispatching) keypress event onto the filter, which is a
    DOM-spec violation and always threw `InvalidStateError`
  * Moving focus to the filter while the native keypress is still bubbling
    was already enough for the browser to deliver the character there;
    the redispatch was unnecessary as well as broken
* Show a friendly message when opening links fails
  * The popup's Open button showed the raw `Error` object's default string
    (e.g. `Error: No group with id: 12345.`) instead of the curated
    title/subtitle messaging used everywhere else in the popup
  * Now shows "Unable to open links" as the title with the underlying
    error as the subtitle
* Add keyboard navigation to the popup's link list
  * ArrowUp/ArrowDown move focus across the currently visible (unfiltered)
    rows; Space toggles the focused row's checkbox
  * Focusing a row via the keyboard highlights the corresponding link on
    the page, matching the existing mouse-hover behavior
* Extract links from image-map areas and formaction buttons (#24)
  * `<area href>` inside `<map>` (image maps) and `<button>`/`<input
    type="submit"|"image">` with a `formaction` attribute are now picked up
    alongside `<a href>`, in the light DOM, inside open shadow roots, and in
    the "selection collapsed inside a single link" special case
  * `<area>` labels fall back to the element's `alt` attribute, since it has
    no text content of its own
# Version 1.8.6
* Show `[empty]` for links with no text, not just missing text (#33)
* Traverse open shadow roots when extracting links (#34)
  * Fixes links not being found on sites that render content in web
    components, e.g. Internet Archive
* Fix links not found when a selection lies entirely inside an open shadow
  root (#35)
  * Browsers collapse such a selection's `Range` to a zero-width point;
    recover the real boundary points via `Selection.getComposedRanges()`
    where supported (Chrome 127+, Firefox 142+)
  * Fixes #30
# Version 1.8.5
* Add copy links to clipboard (#28)
  * Copy button in popup writes checked URLs (newline-separated) to clipboard
  * Context menu item and keyboard shortcut (`osl_copy`) for copy without opening the popup
* Add incognito/private window option (#29)
  * "Incognito/private" checkbox in popup; greyed out with a note if Chrome hasn't granted incognito access
  * When opened from an incognito window, the checkbox is pre-checked so new windows inherit privacy by default; user can uncheck to escape to a regular window
  * Context menu and keyboard commands respect the saved incognito setting
  * If already in an incognito window, "open in current window" stays there rather than creating a new one
# Version 1.8.4
* Fix open in new window from menu or command
# Version 1.8.3
* Fix "automatically snooze tabs" option
# Version 1.8.2
* Add side-by-side mode
* Multiple-display support
* These were making the config take up too much of the popup, so I
  added a hamburger icon to hide/show the config options
* Filter enhancements
  * Disallow inserting newlines.
  * Don't crash if partially entered regexps are invalid
  * Make the placeholder text come back on deleting all the text
  * Make the filter URLs checkbox actuaal search both URL and link text
  * Give the filter focus if any keys are pressed
# Version 1.8.1
* Popup enhancements:
  * Allow filter to match URLs as well as link text
  * Separate hiding duplicates from deduplicating when opening tabs/windows
# Version 1.8.0
* Port to Typescript
  - this brings more assurance of correctness.
* New OSL options
  - `deduplicate`: when true, only open one tab for identical links in the selection.
  - `focus`: when true, make the opened tab active or give the opened window focus.  
    *Note*: New windows may be drawn on top without being given focus, which can be confusing.
* Add persistent settings
  - no longer forced to re-select options in the popup.
  - can customize affect context menu clicks.
  - **Requires `storage` permissions.**
* Command and menu item handlers share code.
* Refactored content script
  - now persistent, and communicates with extension via messages.
* Error handling/messages in popup are more robust.
* Refactor `MakeTabsForLink` into smaller functions.
# Version 1.7.4
* Fix delayed context menu listener registration. [#11](https://github.com/nkrishnaswami/open-selected-links/issues/11)
# Version 1.7.3
* Highlight regex match when using filter in popup.
# Version 1.7.2
* Add keyboard shortcut support.
# Version 1.7.1
* Ensure context menus are always installed.
* Add option to auto-discard/snooze newly-created tabs.
# Version 1.7.0
* Switch to manifest v3 to use promise-based API.
# Version 1.6.1
* Automatically focus the filter text input in the popup.
# Version 1.6
* Add `open selected in tab groups` entry to context menu.
# Version 1.5.1
* Fix broken context menus.
# Version 1.5
* Add support for tab groups. 
* Switch to Manifest v3.
# Version 1.4
* Add context menu items to open links in the current or new window.
* Add button to toggle all visible (unfiltered) links in the popup.
# Version 1.3
* Allow case-insensitive, regular expression-based filtering on the links' text in the popup.
# Version 1.2
* Fix popup width oddness.
# Version 1.1
* Switch to ES6 modules to facilitate code reuse.
* Add a popup to permit opening a subset of links.
* Update content script to look for enclosing anchors as well.
# Version 1.0
* Add a context menu entry to open all links in the selection in a new window.
