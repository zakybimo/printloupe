import type { Capture } from '../browser/captured.js';
import type { Finding } from '../core/types.js';
import { backgroundLoss } from './background-loss.js';
import { darkInkBomb } from './dark-ink-bomb.js';
import { fixedChromeLeak } from './fixed-chrome-leak.js';
import { horizontalOverflow } from './horizontal-overflow.js';
import { missingTheadRepeat } from './missing-thead-repeat.js';
import { SEVERITIES, toFindings } from './model.js';
import { orphanHeading } from './orphan-heading.js';
import { splitElement } from './split-element.js';
import { trailingBlankPage } from './trailing-blank-page.js';

export function audit(capture: Capture): Finding[] {
  const ink = darkInkBomb(capture);
  return [
    ...toFindings('trailing-blank-page', trailingBlankPage(capture)),
    ...toFindings('horizontal-overflow', horizontalOverflow(capture)),
    ...toFindings('split-element', splitElement(capture)),
    ...toFindings('orphan-heading', orphanHeading(capture)),
    ...toFindings('missing-thead-repeat', missingTheadRepeat(capture)),
    ...toFindings('fixed-chrome-leak', fixedChromeLeak(capture)),
    ...toFindings('background-loss', backgroundLoss(capture, ink.surfaces)),
    ...toFindings('dark-ink-bomb', ink.hits),
  ].sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
}
