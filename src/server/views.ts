import { randomBytes } from 'node:crypto';
import type { Preview, View } from '../core/api.js';
import type { Target } from '../core/target.js';
import type { Finding } from '../core/types.js';
import { buildPatch } from '../patch.js';
import { allFindings, type Audit, type AuditRequest, type Session, type Solution } from '../session.js';

export interface WorkbenchDocument {
  slug: string;
  title: string;
  summary: string;
  target: Target;
}

interface Stored {
  document: WorkbenchDocument;
  audit: Audit;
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

  async preview(document: WorkbenchDocument, request: AuditRequest, only: string[] | null): Promise<Preview> {
    const { audit, view } = await this.base(document, request);
    const findings = allFindings(audit);
    const solution = await this.once(['solve', document.slug, request], async () => {
      const solved = await this.session.solve(document.target, request, findings);
      return solved && { ...solved, view: this.store(document, solved.after) };
    });
    const fixes = fixable(findings, solution);
    const every = fixes.map(({ id }) => id);
    const enabled = only ? every.filter((id) => only.includes(id)) : every;
    if (enabled.length === 0) return { ...view, css: '', fixes, enabled };
    if (solution && enabled.length === every.length) return { ...solution.view, css: solution.css, fixes, enabled };

    const css = buildPatch(fixes, enabled);
    const chosen = await this.once(['patch', document.slug, request, css], async () => ({
      view: this.store(document, await this.session.audit(document.target, request, css)),
    }));
    return { ...chosen.view, css, fixes, enabled };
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
    result.catch(() => pending.delete(name));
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
    if (this.renders.size > this.kept) this.renders.delete(this.renders.keys().next().value!);
    return { id, papers: audit.renders.map(({ inspection }) => inspection), crossPaper: audit.crossPaper };
  }
}

function fixable(findings: Finding[], solution: Solution | null): Finding[] {
  const unique = new Map<string, Finding>();
  for (const finding of [...findings, ...(solution?.followUps ?? [])]) {
    if (finding.fix && !unique.has(finding.id)) unique.set(finding.id, finding);
  }
  return [...unique.values()];
}
