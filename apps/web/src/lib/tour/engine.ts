import { driver, type Driver } from 'driver.js';
import 'driver.js/dist/driver.css';

export interface HighlightOptions {
  anchor: string;
  title: string;
  body: string;
  /** Text for the acknowledge button; omitted when the step closes on a real action. */
  ackLabel?: string;
  exitLabel: string;
  /** Shown INSTEAD of the anchor when the anchor never appears — never a dead end. */
  skipLabel: string;
  onAck?: () => void;
  onSkip: () => void;
  onExit: () => void;
}

/** How long to wait for a step's anchor before giving up and re-trying later. */
const ANCHOR_TIMEOUT_MS = 4000;

/**
 * Waits for the anchor to exist. Steps point at things that appear after a fetch
 * (a client row, a plan card), so "not there yet" is the normal case, not an error.
 */
function waitForAnchor(selector: string, signal: AbortSignal): Promise<Element | null> {
  const existing = document.querySelector(selector);
  if (existing) return Promise.resolve(existing);

  return new Promise((resolve) => {
    const finish = (element: Element | null) => {
      observer.disconnect();
      window.clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve(element);
    };
    const onAbort = () => finish(null);
    const observer = new MutationObserver(() => {
      const found = document.querySelector(selector);
      if (found) finish(found);
    });
    const timer = window.setTimeout(() => finish(null), ANCHOR_TIMEOUT_MS);

    signal.addEventListener('abort', onAbort);
    observer.observe(document.body, { childList: true, subtree: true });
  });
}

/**
 * The visual layer, and nothing else: which step is current lives on the server,
 * and a step ends when the data says so. driver.js only cuts a hole in the overlay,
 * puts a plate next to it, and — crucially — blocks every tap outside the hole.
 * That blocking IS the "rails" of the tour; no router guard is needed.
 */
export function createTourDriver(): {
  show: (options: HighlightOptions) => Promise<boolean>;
  destroy: () => void;
} {
  let instance: Driver | null = null;
  let pending: AbortController | null = null;
  let shown: string | null = null;

  const teardown = () => {
    instance?.destroy();
    instance = null;
    shown = null;
  };

  return {
    async show(options: HighlightOptions): Promise<boolean> {
      // Any cache write re-runs the caller's effect; repainting the same step on
      // each of them would make the highlight flicker.
      const signature = `${options.anchor}|${options.title}`;
      if (instance && shown === signature && document.querySelector(options.anchor)) return true;
      pending?.abort();
      pending = new AbortController();
      const element = await waitForAnchor(options.anchor, pending.signal);
      if (pending.signal.aborted) return false;

      teardown();
      instance = driver({
        allowClose: false,
        // The app re-renders on its own clock (a running "now", refetches), and
        // every driver refresh restarts the fade — leaving the overlay stuck near
        // transparent. No animation: the cutout is simply there.
        animate: false,
        // Everything but the highlighted element is dead — the point of the tour.
        disableActiveInteraction: false,
        popoverClass: 'tour-popover',
        onPopoverRender: (popover) => {
          // `showButtons: []` would hide the whole footer, ours included — so the
          // library's own controls are removed one by one instead. There is no
          // "Next": steps end when the deed lands on the server.
          popover.previousButton.remove();
          popover.nextButton.remove();
          popover.closeButton.remove();
          popover.footer.style.display = 'flex';
          // With no anchor there is nothing to act on, so the step MUST offer a way
          // out — otherwise a missing element locks the app behind the overlay.
          const primaryLabel = element ? options.ackLabel : options.skipLabel;
          const primaryAction = element ? options.onAck : options.onSkip;
          if (primaryLabel && primaryAction) {
            const ack = document.createElement('button');
            ack.type = 'button';
            ack.textContent = primaryLabel;
            ack.className = 'tour-btn tour-btn-primary';
            ack.addEventListener('click', () => primaryAction());
            popover.footerButtons.appendChild(ack);
          }
          const exit = document.createElement('button');
          exit.type = 'button';
          exit.textContent = options.exitLabel;
          exit.className = 'tour-btn tour-btn-ghost';
          exit.addEventListener('click', () => options.onExit());
          popover.footerButtons.appendChild(exit);
        },
      });
      instance.highlight({
        ...(element ? { element: element as HTMLElement } : {}),
        popover: { title: options.title, description: options.body },
      });
      shown = element ? signature : null;
      return element !== null;
    },

    destroy() {
      pending?.abort();
      pending = null;
      teardown();
    },
  };
}
