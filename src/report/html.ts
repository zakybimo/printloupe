import type { CheckResult, Finding, Inspection } from '../core/types.js';
import { encodePng } from '../pdf/png.js';
import type { Audit, Render, Session } from '../session.js';
import { countSuffix, describePatch, describeSetup, plural, printableLines } from './shared.js';

const SHEET_SCALE = 1.5;

export async function htmlReport(result: CheckResult, audit: Audit, session: Session): Promise<string> {
  const sections = await Promise.all(audit.renders.map((render) => paperSection(render, session)));
  const { error, warn } = result.summary;
  const patch = result.patch
    ? `<section><h2>Print patch</h2><p>${escape(describePatch(result)!)}</p><pre>${escape(result.patch.css)}</pre></section>`
    : '';
  const cross = result.crossPaper.length > 0 ? `<section><h2>Across papers</h2>${list(result.crossPaper)}</section>` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Print check of ${escape(result.target)}</title>
<style>${CSS}</style>
</head>
<body>
<main>
<h1>${plural(error, 'error')}, ${plural(warn, 'warning')}</h1>
<p class="target">${escape(result.target)}</p>
<p class="quiet">${escape(result.browser)}, printloupe ${escape(result.version)}</p>
${sections.join('\n')}
${cross}
${patch}
</main>
</body>
</html>
`;
}

async function paperSection({ inspection, capture }: Render, session: Session): Promise<string> {
  const sheets = await Promise.all(
    inspection.sheets.map(async ({ page }) => {
      const png = await encodePng(session.engine.rasterize(capture.pdf.on, page, SHEET_SCALE));
      return sheetFigure(inspection, page, png);
    }),
  );
  const notices = inspection.notices.map((notice) => `<p>${escape(notice)}</p>`).join('');
  const findings = inspection.findings.length > 0 ? list(inspection.findings) : '<p>No problems found.</p>';
  return `<section><h2>${escape(describeSetup(inspection))}</h2>${notices}${findings}<div class="sheets">${sheets.join('')}</div></section>`;
}

function sheetFigure(inspection: Inspection, page: number, png: Buffer): string {
  const { widthPt, heightPt, inkPercent, inkPercentNoBg } = inspection.sheets[page - 1]!;
  const share = (value: number, total: number) => `${((value / total) * 100).toFixed(2)}%`;
  const marks = inspection.findings.flatMap((finding, index) =>
    finding.locations
      .filter((location) => location.page === page)
      .map(
        ({ x, y, width, height }) =>
          `<span class="mark ${finding.severity}" style="left:${share(x, widthPt)};top:${share(y, heightPt)};width:${share(Math.min(width, widthPt - x), widthPt)};height:${share(Math.min(height, heightPt - y), heightPt)}"><b>${index + 1}</b></span>`,
      ),
  );
  return `<figure><div class="sheet"><img width="${Math.round(widthPt)}" height="${Math.round(heightPt)}" alt="Page ${page} as printed" src="data:image/png;base64,${png.toString('base64')}">${marks.join('')}</div><figcaption>Page ${page} of ${inspection.sheets.length} - ${inkPercent}% ink, ${inkPercentNoBg}% without backgrounds</figcaption></figure>`;
}

function list(findings: Finding[]): string {
  const items = findings.map(
    (finding) =>
      `<li><p><b class="${finding.severity}">${finding.severity}</b> <strong>${escape(finding.message)}${countSuffix(finding)}</strong></p><p><code>${escape(finding.selector)}</code> <span class="quiet">${finding.rule}</span></p><p>${escape(finding.evidence)} ${escape(finding.advice)}</p></li>`,
  );
  return `<ol>${items.join('')}</ol>`;
}

function escape(text: string): string {
  return printableLines(text).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`).replaceAll('&#38;', '&amp;');
}

const CSS = `
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 "Libre Franklin","Franklin Gothic Medium",Arial,sans-serif;color:#1a1a1a;background:#fff}
main{max-width:1100px;margin:0 auto;padding:32px 20px}
h1{margin:0;font-size:28px;line-height:1.2}
h2{margin:36px 0 8px;font-size:18px}
p{margin:0 0 4px}
.target,code,pre{overflow-wrap:anywhere}
.quiet{color:#595959}
code,pre{font-family:ui-monospace,"Cascadia Code",Menlo,Consolas,monospace;font-size:13px}
pre{white-space:pre-wrap;padding:14px;border-top:1px solid #1a1a1a;border-bottom:1px solid #1a1a1a}
ol{padding-left:24px}
li{margin-bottom:14px}
.error{color:#b3005a}.warn{color:#7a5600}.info{color:#00658f}
.sheets{display:flex;flex-wrap:wrap;gap:24px;margin-top:16px}
figure{margin:0;width:min(100%,320px)}
.sheet{position:relative;outline:1px solid #8c8c8c}
img{display:block;width:100%;height:auto}
.mark{position:absolute;outline:2px solid currentColor}
.mark b{position:absolute;left:0;top:0;min-width:18px;padding:0 4px;font-size:12px;line-height:18px;text-align:center;color:#fff;background:#b3005a;print-color-adjust:exact;-webkit-print-color-adjust:exact}
.mark.warn b{background:#7a5600}.mark.info b{background:#00658f}
@media print{main{max-width:none;padding:0}h1,h2{break-after:avoid}li,figure{break-inside:avoid}.sheets{display:block}figure{display:inline-block;margin:0 16px 16px 0;width:300px}}
`;
