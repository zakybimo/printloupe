import { randomBytes } from 'node:crypto';
import type { Preview, View } from '../core/api.js';
import type { Target } from '../core/target.js';
import type { Finding, PaperName } from '../core/types.js';
import { buildPatch } from '../patch.js';
import { allFindings, lossesBetween, type Audit, type AuditRequest, type Session } from '../session.js';

export interface WorkbenchDocument {
  slug: string;
  title: string;
  summary: string;
  /** The papers it opens on, if not the ones asked for on the command line. */
  papers?: PaperName[];
  target: Target;
}

interface Stored {
  document: WorkbenchDocument;
  audit: Audit;
  /** Drops the cached result that refers to these sheets. */
  forget?: () => void;
}

const KEPT_RENDERS = 24;

/** Renders on demand and remembers the results until the source changes. */
export class Views {
  private readonly prefix = randomBytes(4).toString('hex');
  private counter = 0;
  private readonly renders = new Map<string, Stored>();
  private pending = new Map<string, Promise<unknown>>();

  constructor(
    private readonly session: Session,
    private readonly onFiles: (files: string[]) => void,
    private readonly kept = KEPT_RENDERS,
  ) {}

  /** Forgets cached results. Images of older renders stay available to pages that still show them. */
  invalidate(): void {
    this.pending = new Map();
  }

  find(id: string): Stored | undefined {
    return this.renders.get(id);
  }

  async view(document: WorkbenchDocument, request: AuditRequest): Promise<View> {
    return (await this.base(document, request)).view;
  }

  /** Renders with every fix except the ones left out, or with the given CSS instead. */
  async preview(document: WorkbenchDocument, request: AuditRequest, without: string[], custom?: string): Promise<Preview> {
    const { audit, view } = await this.base(document, request);
    const findings = allFindings(audit);
    const solution = await this.once(['solve', document.slug, request], async () => {
      const solved = await this.session.solve(document.target, request, findings);
      return solved && { css: solved.css, followUps: solved.followUps, losses: lossesBetween(audit, solved.after), view: this.store(document, solved.after) };
    });
    const all = [...findings, ...(solution?.followUps ?? [])];
    const fixes = fixable(all);
    const enabled = custom === undefined ? fixes.map(({ id }) => id).filter((id) => !without.includes(id)) : [];
    // From all findings, because the same problem can need different CSS on another paper.
    const css = custom ?? (enabled.length > 0 ? buildPatch(all, enabled) : '');
    const about = { css, custom: custom !== undefined, fixes, enabled };
    if (!css.trim()) return { ...view, ...about, hidden: [], unreadable: [] };
    if (solution?.css === css) return { ...solution.view, ...about, ...solution.losses };

    const chosen = await this.once(['patch', document.slug, request, css], async () => {
      const after = await this.session.audit(document.target, request, css);
      return { losses: lossesBetween(audit, after), view: this.store(document, after) };
    });
    return { ...chosen.view, ...about, ...chosen.losses };
  }

  private base(document: WorkbenchDocument, request: AuditRequest): Promise<{ audit: Audit; view: View }> {
    return this.once(['view', document.slug, request], async () => {
      const audit = await this.session.audit(document.target, request);
      this.onFiles(audit.renders.flatMap(({ capture }) => capture.files));
      return { audit, view: this.store(document, audit) };
    });
  }

  /** Reuses an earlier result, as long as the sheets it refers to are still stored. */
  private async once<T extends { view: View } | null>(key: unknown[], work: () => Promise<T>): Promise<T> {
    const { pending } = this;
    const name = JSON.stringify(key);
    const known = pending.get(name) as Promise<T> | undefined;
    if (known) {
      const value = await known;
      if (value === null || this.touch(value.view.id)) return value;
    }
    const result = work();
    pending.set(name, result);
    const forget = () => {
      if (pending.get(name) === result) pending.delete(name);
    };
    result.then((value) => {
      const stored = value && this.renders.get(value.view.id);
      if (stored) stored.forget = forget;
    }, forget);
    return result;
  }

  private touch(id: string): boolean {
    const stored = this.renders.get(id);
    if (!stored) return false;
    this.renders.delete(id);
    this.renders.set(id, stored);
    return true;
  }

  private store(document: WorkbenchDocument, audit: Audit): View {
    const id = `${this.prefix}-${++this.counter}`;
    this.renders.set(id, { document, audit });
    if (this.renders.size > this.kept) {
      const [oldest, { forget }] = this.renders.entries().next().value!;
      this.renders.delete(oldest);
      forget?.();
    }
    return { id, papers: audit.renders.map(({ inspection }) => inspection), crossPaper: audit.crossPaper };
  }
}

function fixable(findings: Finding[]): Finding[] {
  const unique = new Map<string, Finding>();
  for (const finding of findings) {
    if (finding.fix && !unique.has(finding.id)) unique.set(finding.id, finding);
  }
  return [...unique.values()];
}
