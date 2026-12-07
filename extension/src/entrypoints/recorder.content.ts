import { record } from '@rrweb/record';
import type { eventWithTime } from '@rrweb/types';
import { ActionRecorder, elementMap, setMaskSelectors } from '@/collector/actions';
import { BLOCK_SELECTOR, scrubRecording } from '@/collector/recording';
import { PRIVACY_KEY, privacySettings, setCustomRedaction } from '@/collector/sanitize';
import type { Action } from '@/protocol/Action';
import type { PageElement } from '@/protocol/PageElement';

/** A full DOM checkpoint this often, so a replay can start near any moment of the window. */
const CHECKOUT_MS = 60_000;
/** The page sends what it recorded this often; the background keeps the window across pages. */
const SEND_MS = 1000;
/** Elements named for marks; the daemon keeps at most 800. */
const MAX_ELEMENTS = 800;

/** lens-ping: the background asks whether a recorder runs in this page; it answers true. */
export type RecorderRequest = { kind: 'lens-prepare' } | { kind: 'lens-snapshot' } | { kind: 'lens-ping' };
/** What the page holds for a capture: recording and steps not sent yet, and what is on screen. */
export interface Prepared {
  recording: eventWithTime[];
  pending: Action[];
  elements: PageElement[];
}
export type RecorderMessage =
  | { kind: 'lens-action'; action: Action }
  | { kind: 'lens-replay'; events: eventWithTime[] }
  | { kind: 'lens-should-record' }
  /** A script error of the page, heard in the page's own world (see `hearErrors` in the background). */
  | { kind: 'lens-error'; text: string }
  /** Console error/warning or CSP violation heard in the page's own world when no debugger is attached. */
  | { kind: 'lens-console'; level: 'error' | 'warning'; text: string; source?: string };

// Started by the background (registration: 'runtime'): registered for the granted project sites at
// document_start, and injected into tabs that were open before. Started with the page, it records
// nothing until the background says the tab collects; on a no, it ends and forgets what it held.
export default defineContentScript({
  registration: 'runtime',
  async main() {
    const scope = globalThis as typeof globalThis & { __lensRecorder?: boolean };
    if (scope.__lensRecorder) return;
    scope.__lensRecorder = true;

    // The person's own rules (Settings in the app), as the background stored them. They apply
    // from the next page on when they change.
    let stored: unknown = null;
    try {
      stored = (await browser.storage.local.get(PRIVACY_KEY))[PRIVACY_KEY];
    } catch {
      // No storage here: the built-in rules only.
    }
    const privacy = privacySettings(stored);
    setCustomRedaction(privacy);
    const masked = setMaskSelectors(privacy.maskSelectors);

    /** Undefined while the background has not answered: everything waits in this page. */
    let allowed: boolean | undefined;
    let held: Action[] = [];
    let heldPageEvents: RecorderMessage[] = [];
    const MAX_HELD_PAGE_EVENTS = 100;
    let unsent: eventWithTime[] = [];
    const stopRecording = record({
      emit(event) {
        scrubRecording(event);
        unsent.push(event);
      },
      checkoutEveryNms: CHECKOUT_MS,
      // Typed values and editable text never leave the page. Hidden inputs, token meta tags and
      // marked elements are not recorded at all.
      maskAllInputs: true,
      maskTextSelector: '[contenteditable], [contenteditable] *',
      blockSelector: [BLOCK_SELECTOR, ...masked].join(', '),
      recordCanvas: false,
      collectFonts: false,
      // Started at document_start: the first copy of the page as soon as its HTML is parsed.
      recordAfter: 'DOMContentLoaded',
    });

    // A page that replaces its <html> (React's root error page) leaves rrweb with the removed tree,
    // and the replay stops there: a fresh copy of the page then.
    const rootWatch = new MutationObserver((changes) => {
      if (!changes.some((change) => [...change.addedNodes].includes(document.documentElement))) return;
      try {
        record.takeFullSnapshot(true);
      } catch {
        // Not recording yet.
      }
    });
    rootWatch.observe(document, { childList: true });

    // Steps go to the background as they happen, so they outlive this document.
    let collecting: Action[] | null = null;
    const steps = new ActionRecorder(document, (action) => {
      if (collecting) return void collecting.push(action);
      if (allowed === undefined) return void held.push(action);
      send({ kind: 'lens-action', action });
    });
    steps.start();
    // After the extension reloads or updates, this script stays without an extension: sending
    // then throws at once. It stops itself instead of failing on every event.
    const send = (message: RecorderMessage) => {
      try {
        if (!browser.runtime?.id) return retire();
        void browser.runtime.sendMessage(message).catch(() => {});
      } catch {
        retire();
      }
    };
    const sendReplay = () => {
      if (allowed !== true || !unsent.length) return;
      const events = unsent;
      unsent = [];
      send({ kind: 'lens-replay', events });
    };
    const timer = setInterval(sendReplay, SEND_MS);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || retired) return;
      const data = e.data as {
        lensError?: unknown;
        lensConsole?: { level?: unknown; text?: unknown; source?: unknown };
      } | null;
      if (!data || typeof data !== 'object') return;
      let msg: RecorderMessage | null = null;
      if (typeof data.lensError === 'string' && data.lensError) {
        msg = { kind: 'lens-error', text: data.lensError.slice(0, 2000) };
      } else if (
        data.lensConsole &&
        typeof data.lensConsole === 'object' &&
        (data.lensConsole.level === 'error' || data.lensConsole.level === 'warning') &&
        typeof data.lensConsole.text === 'string' &&
        data.lensConsole.text
      ) {
        msg = {
          kind: 'lens-console',
          level: data.lensConsole.level,
          text: data.lensConsole.text.slice(0, 2000),
          ...(typeof data.lensConsole.source === 'string' && data.lensConsole.source
            ? { source: data.lensConsole.source.slice(0, 500) }
            : {}),
        };
      }
      if (!msg) return;
      if (allowed === undefined) {
        if (heldPageEvents.length < MAX_HELD_PAGE_EVENTS) heldPageEvents.push(msg);
        return;
      }
      if (allowed === true) send(msg);
    };
    window.addEventListener('message', onMessage);
    // A click that navigates ends this document before the next send: its last changes and steps
    // go now, while the page is still here.
    const leave = () => {
      steps.flushAll();
      sendReplay();
    };
    const hidden = () => document.visibilityState === 'hidden' && leave();
    addEventListener('pagehide', leave);
    document.addEventListener('visibilitychange', hidden);
    function retire() {
      retired = true;
      browser.runtime.onMessage.removeListener(listen);
      clearInterval(timer);
      window.removeEventListener('message', onMessage);
      removeEventListener('pagehide', leave);
      document.removeEventListener('visibilitychange', hidden);
      steps.stop();
      rootWatch.disconnect();
      stopRecording?.();
      unsent = [];
      held = [];
      heldPageEvents = [];
    }
    let retired = false;

    function listen(message: RecorderRequest, _sender: unknown, reply: (answer: Prepared | true) => void) {
      if (retired) return;
      if (message?.kind === 'lens-ping') {
        reply(true);
        return;
      }
      if (message?.kind === 'lens-snapshot') {
        // A session starts: its replay begins with a fresh copy of the page.
        // Before DOMContentLoaded rrweb has no copy yet, and its first one is fresh anyway.
        try {
          record.takeFullSnapshot(true);
        } catch {
          // Not recording yet.
        }
        return;
      }
      if (message?.kind !== 'lens-prepare') return;
      collecting = [];
      steps.flushAll();
      // Asked for a capture: the background collects here, so the steps held for its answer go too.
      const pending = [...held, ...collecting];
      held = [];
      collecting = null;
      const recording = unsent;
      unsent = [];
      reply({ recording, pending, elements: elementMap(document, MAX_ELEMENTS) } satisfies Prepared);
    }
    browser.runtime.onMessage.addListener(listen);

    const answer = (yes: unknown) => {
      if (retired) return;
      if (yes !== true) {
        // Not a page Lens collects on: nothing it held leaves, and a later start can run again.
        retire();
        scope.__lensRecorder = false;
        return;
      }
      allowed = true;
      for (const action of held) send({ kind: 'lens-action', action });
      held = [];
      for (const pageEvent of heldPageEvents) send(pageEvent);
      heldPageEvents = [];
      sendReplay();
    };
    try {
      void browser.runtime.sendMessage({ kind: 'lens-should-record' } satisfies RecorderMessage).then(answer, () => answer(false));
    } catch {
      answer(false);
    }
  },
});
