# printloupe

DevTools for `@media print`. printloupe prints your page with real Chromium, shows you the sheets, points at what broke, and writes a small CSS patch that it has already tested by printing the page again.

![The workbench with a dashboard printed on A4. Numbered markers point at problems and a loupe magnifies a table that is cut off at the margin.](docs/images/workbench.png)

Print emulation in Chrome DevTools applies your print styles, but it has no pages. It cannot show a table row cut in half, a blank last sheet, or a status badge that vanishes because "Background graphics" is off by default.

## Try it

```sh
npx printloupe demo
```

This opens four sample documents that print badly: an invoice, a resume, a dashboard and an 80 mm till receipt. Choose **Compare** to see the original and the patched print of each page on one sheet, and drag the divider between them:

![The same dashboard in Compare. Left of a cyan divider is the dark original with its markers, right of it the patched print with dark text on white and a table that fits the page.](docs/images/compare.png)

You need Node 22.13 or newer and a Chromium browser. printloupe looks for a Playwright Chromium of any version, then Chrome, then Edge. If it finds none:

```sh
npx playwright install chromium
```

## Inspect a page

```sh
npx printloupe invoice.html --watch
npx printloupe http://localhost:3000/invoices/42 --paper a4,letter --open
```

The workbench renders on A4, US Letter, US Legal or an 80 mm thermal roll, in both orientations and with four margin sizes. You can put A4 next to Letter, switch background graphics off, and see the sheets in grayscale, as a black and white laser printer would print them. With `--watch` it prints again when the HTML or any local file it loads changes.

Under **Print patch** you can leave out single fixes or edit the CSS yourself. **Apply CSS**, or Ctrl+Enter, prints the page with your version and audits it again. **Download PDF** then gives you that print. Your files are never changed, so copy the CSS when you are happy with it. This also works on a page that needed no fixes.

Every sheet shows its ink coverage: 0% is blank paper and 100% is solid black. It is the average darkness of the page, so use it to compare two versions of a page, not to predict how long a cartridge lasts.

Keys: `j` and `k` step through the findings, `l` toggles the loupe, `b` the background graphics, `g` grayscale, `c` Compare and `p` the patched sheets. The arrow keys move the divider when it has the focus, in steps of 10% with Shift. If they get in the way, for example with speech input, untick **Single-key shortcuts** below the results. The browser remembers it.

## Check in CI

```console
$ npx printloupe check samples/invoice.html

A4 portrait, default margins: 3 pages
  Ink per page: 5%, 3%, 0%. Without background graphics: 2%, 1%, 0%.
  error  trailing-blank-page  Page 3 is blank
         .invoice  The PDF has 3 pages and nothing is printed on page 3.
  error  split-element  Table row is cut between pages 1 and 2
         .items tbody tr  32pt of its 56pt height is on page 1.
  warn   background-loss  Background disappears when "Background graphics" is off
         .status  100% of its area changes between the two PDFs.
  warn   background-loss  Background disappears when "Background graphics" is off (4 elements)
         .items th  100% of its area changes between the two PDFs.

2 errors, 2 warnings
The generated patch clears all of them (A4: 3 to 2 pages). See it with "printloupe inspect", or get the CSS from --markdown or --json.
```

The exit code is 0 when the page passes, 1 when it has errors, and 2 when it could not be checked. With `--fail-on warn`, warnings give 1 as well.

| Option | Effect |
| --- | --- |
| `--paper a4,letter` | Papers to print on: `a4`, `letter`, `legal`, `thermal` |
| `--landscape` | Turn the sheet sideways |
| `--margins narrow` | `none`, `narrow`, `default` or `wide` |
| `--fail-on warn` | Fail on warnings too. The default is `error` |
| `--json`, `--markdown` | Change what is printed to stdout. Both include the patch and the ink per page |
| `--html report.html` | Write a report with the rendered sheets |
| `--pdf out.pdf` | Keep the PDF, one file per paper |
| `--browser <path>` | Use a specific browser. `PRINTLOUPE_BROWSER` does the same |
| `--no-sandbox` | Run Chromium without its sandbox. `PRINTLOUPE_NO_SANDBOX=1` does the same |

Chromium runs in its sandbox, because the page being checked may come from anywhere. Some containers, and Ubuntu 23.10 or newer with a Playwright Chromium, do not allow that. printloupe then exits with 2 and says so. Pass `--no-sandbox` only for pages you trust.

Reports leave out a user name and password in the URL, and the folders a local file is stored in.

GitHub's Ubuntu runners already have Chrome:

```yaml
name: Print check
on: pull_request
jobs:
  print:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx printloupe check public/invoice.html --paper a4,letter --markdown >> "$GITHUB_STEP_SUMMARY"
```

## Use it from an AI assistant

`printloupe mcp` is a [Model Context Protocol](https://modelcontextprotocol.io) server. With it, an assistant can check a page, test its own CSS and look at the printed sheets while it works on your stylesheet.

In Claude Code, run this in your project:

```sh
claude mcp add printloupe -- npx -y printloupe mcp
```

Other clients take a configuration like this one. Name the folder with your pages, because these clients rarely start in it:

```json
{
  "mcpServers": {
    "printloupe": {
      "command": "npx",
      "args": ["-y", "printloupe", "mcp", "--root", "/path/to/your/project"]
    }
  }
}
```

Then ask for something like "check how invoice.html prints on A4 and Letter, and fix it".

| Tool | What the assistant gets |
| --- | --- |
| `check_print` | The problems with their selectors and measurements, and a patch that was tested by printing again |
| `try_css` | What its own CSS clears, leaves or breaks, compared with the page as it is |
| `view_sheet` | A picture of one printed page, with or without background graphics |

The tools never change your files. They open files in the working folder, or the one given with `--root`, and pages on this computer, such as a local dev server. `--allow-remote` adds pages on other hosts. `--browser` and `--no-sandbox` work as they do for `check`.

The same limits hold for the page itself: frames, redirects and popups cannot open anything else, and the result says when a frame or a local file is missing for that reason. A page can still load images, styles and scripts from the web, and its text reaches the assistant. Only check pages you would let the assistant read.

## Rules

| Rule | Level | Reports |
| --- | --- | --- |
| `trailing-blank-page` | error | The last page is blank, or its content covers 5% or less of the height |
| `horizontal-overflow` | error, warn | Content is cut off at the paper edge or inside a scroll container. A warning if Chromium shrank the whole page to make it fit |
| `split-element` | error, warn | A table row, figure or signature block is cut by a page break. A warning for cards, which also covers a figure inside one. Boxes taller than 60% of a page are left alone |
| `orphan-heading` | warn | A heading sits at the foot of a page and its content starts on the next one. A page break you asked for, as after a cover, is left alone |
| `missing-thead-repeat` | warn | A table continues on a page without its column headers |
| `background-loss` | warn | A background carries meaning and disappears when background graphics are off |
| `fixed-chrome-leak` | warn, info | Fixed bars, navigation or buttons are printed. Info for a fixed element that covers nothing, unless it is a button or another control |
| `paper-size-parity` | warn, info | A4 and Letter need a different number of pages. A warning if one of them fits on a single page |
| `dark-ink-bomb` | warn | At least 35% of a page prints dark, and a dark surface that covers at least 20% of the sheet is part of the cause |

Every rule except `missing-thead-repeat` for tables with no `<thead>` can produce CSS. That one needs a markup change, and printloupe says so. Fixes are left out when the page already sets the property and Chromium ignores it.

## How it measures

printloupe never guesses where a page break falls. It prints your page several times with different paint:

1. With background graphics on and off. These are the PDFs you see and download, and the pixels that differ are the lost backgrounds. Ink coverage is measured on the same two.
2. With an invisible frame that shows the real printable area, because an `@page` rule can override the margins you asked for.
3. With a unique background colour on every element. Backgrounds do not move page breaks, so the coloured rectangles in this PDF give the exact position of every element on every sheet.

[docs/design.md](docs/design.md) has the details.

## Limits

- Only Chromium. Firefox and Safari break pages differently.
- Content inside iframes is printed but not audited. Problems inside shadow roots are reported without a patch.
- Pages that need a login have to be reachable by the headless browser, for example through a local preview build.
- printloupe checks that a patch hides nothing and leaves no text or graphics hard to read, and says so if it does. A photo or a strong gradient behind the text can fool that check, so look at the sheets.
- It can darken text, generated content, form values and SVG labels. The lines and shapes of an SVG, a canvas and images keep their colours, so a light chart may need print colours of its own.
- CSS you write in the workbench, or an assistant sends over MCP, can be up to 64 KB. An `@import` in it has no effect, so paste the rules themselves.
- A patch is a starting point. It uses the selectors it finds, so move the rules to where they belong in your stylesheet.

## From Node

```ts
import { check } from 'printloupe';

const result = await check('invoice.html', { papers: ['a4', 'letter'] });
console.log(result.summary, result.patch?.css);
```

To check many pages with one browser, use `Session`:

```ts
import { resolveTarget, Session } from 'printloupe';

const session = await Session.start();
for (const file of ['invoice.html', 'receipt.html']) {
  const { summary } = await session.check(resolveTarget(file), { papers: ['a4'] });
  console.log(file, summary);
}
await session.close();
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Pages that print badly and are not caught, or are flagged by mistake, make the best bug reports.

## License

[MIT](LICENSE). The workbench bundles Preact and the Libre Franklin typeface, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
