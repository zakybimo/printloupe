export { resolveTarget, type Target } from './core/target.js';
export { UserError } from './core/errors.js';
export type {
  AuditSummary,
  Box,
  CheckResult,
  CssRule,
  CssTrial,
  Finding,
  Fragment,
  Inspection,
  LostContent,
  MarginName,
  Orientation,
  PageSetup,
  PaperName,
  PatchResult,
  PrintChanges,
  RuleId,
  Severity,
  SheetInfo,
} from './core/types.js';
export { Session, type Audit, type AuditRequest, type Render, type SessionOptions } from './session.js';
export { VERSION } from './version.js';

import { resolveTarget } from './core/target.js';
import type { CheckResult } from './core/types.js';
import { Session, type AuditRequest, type SessionOptions } from './session.js';

/** Audits one page and closes the browser again. Use `Session` directly to check many pages. */
export async function check(input: string, request: Partial<AuditRequest> & SessionOptions = {}): Promise<CheckResult> {
  const { browser, sandbox, papers = ['a4'], ...options } = request;
  const session = await Session.start({ browser, sandbox });
  try {
    const { audit: _, ...result } = await session.check(resolveTarget(input), { papers, ...options });
    return result;
  } finally {
    await session.close();
  }
}
