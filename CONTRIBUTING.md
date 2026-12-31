# Contributing

## Setup

You need Node 22.13 or newer and pnpm.

```sh
pnpm install
pnpm exec playwright install chromium
pnpm build
pnpm demo
```

To work on the workbench with live reload, run `node dist/bin.js demo --no-open` in one terminal and `pnpm dev:ui` in another.

## Tests

| Command | Covers |
| --- | --- |
| `pnpm test:unit` | Pure logic, no browser |
| `pnpm test:integration` | Rules, patches, CLI, server and MCP tools against real Chromium |
| `pnpm test:e2e` | The built CLI and MCP server as processes, and the workbench in a browser. Run `pnpm build` first |
| `pnpm verify` | Everything CI runs |

Browser behaviour is never mocked. If a rule depends on how Chromium breaks a page, its test has to print that page.

## Where things are

| Path | Contents |
| --- | --- |
| `src/browser` | Finding a browser, printing, and measuring elements inside the page |
| `src/pdf` | Reading and rasterising PDFs with PDFium |
| `src/audit` | One file per rule |
| `src/patch.ts` | Turning fixes into a stylesheet |
| `src/session.ts` | Audits, and patches that are checked by printing again |
| `src/report`, `src/cli` | Output formats and commands |
| `src/server`, `workbench` | The local server and its Preact page |
| `src/mcp` | The MCP server: its tools, what they may open, and their text |
| `samples` | The demo documents. `test/integration/samples.test.ts` pins what they show |

## Adding or changing a rule

1. In `test/integration/rules.test.ts`, add a page that shows the problem and a near miss that must stay quiet.
2. Write the rule in `src/audit`. It receives element facts, their fragments on each sheet and the page pixels. Report what was measured in `evidence`.
3. If CSS can fix it, return a `fix` and add a case to `test/integration/session.test.ts`, which prints the page with the patch and expects the finding to be gone. If CSS cannot fix it, return `null` and explain the markup change in `advice`.
4. Update the rules table in the README.

False alarms cost more trust than missed problems. When a page could be fine on purpose, stay quiet or report `info`.

## Pull requests

Keep them to one topic, and use a short prefix in the commit subject such as `feat:`, `fix:` or `docs:`. Please include a screenshot for changes to the workbench.
