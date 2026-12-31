import type { Page } from 'playwright-core';
import { UserError } from '../core/errors.js';
import type { Target } from '../core/target.js';

export interface Limits {
  /** Throws if the page tried to leave for a place its target does not allow. */
  check(): void;
  /** Says what is missing from the print. */
  notices(): string[];
}

/** Holds a page to what its target allows, before a request is sent. */
export async function applyLimits(page: Page, { allows, shown }: Target): Promise<Limits> {
  const files = new Set<string>();
  const frames = new Set<string>();
  let strayed: string | null = null;
  const refuse = (url: string, main: boolean) => {
    if (main) strayed ??= url;
    else (url.startsWith('file:') ? files : frames).add(url);
  };

  if (allows) {
    // Popups are never printed, so they load nothing at all.
    await page.context().route(
      () => true,
      (route, request) => {
        if (request.serviceWorker()) return route.continue();
        const frame = frameOf(request);
        if (frame?.page() !== page) return route.abort('accessdenied');
        const url = request.url();
        const opens = request.isNavigationRequest();
        if (!(opens || url.startsWith('file:')) || allows(url)) return route.continue();
        refuse(url, opens && frame === page.mainFrame());
        return route.abort('accessdenied');
      },
    );

    // Playwright follows redirects without asking its routes. Chromium pauses for each of them, also while it loads a frame.
    const chromium = await page.context().newCDPSession(page);
    const { frameTree } = await chromium.send('Page.getFrameTree');
    chromium.on('Fetch.requestPaused', ({ requestId, request, frameId }) => {
      const allowed = allows(request.url);
      if (!allowed) refuse(request.url, frameId === frameTree.frame.id);
      const answer = allowed ? chromium.send('Fetch.continueRequest', { requestId }) : chromium.send('Fetch.failRequest', { requestId, errorReason: 'AccessDenied' });
      // The page may be gone by now.
      answer.catch(() => {});
    });
    await chromium.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document' }] });

    // A redirect inside a frame of another site gets past both, so what it shows must not be reported.
    page.on('framenavigated', (frame) => {
      if (/^(?:https?|file):/.test(frame.url()) && !allows(frame.url())) strayed ??= frame.url();
    });
  }

  return {
    check() {
      if (strayed) throw new UserError(`${shown} moved on to ${URL.parse(strayed)?.host || 'another file'}, which may not be opened.`);
    },
    notices: () => [
      ...missing(files.size, 'local file', 'outside the allowed folder'),
      ...missing(frames.size, 'frame', frames.size === 1 ? 'from another host' : 'from other hosts'),
    ],
  };
}

function missing(count: number, what: string, where: string): string[] {
  if (count === 0) return [];
  return [`${count} ${what}${count === 1 ? '' : 's'} ${where} ${count === 1 ? 'was' : 'were'} not loaded, so the page may look different.`];
}

/** Null for the first request of a popup, which has no frame yet. */
function frameOf(request: { frame(): ReturnType<Page['mainFrame']> }) {
  try {
    return request.frame();
  } catch {
    return null;
  }
}
