# printloupe

DevTools for `@media print`. printloupe prints your page with real Chromium, shows you the sheets, points at what broke, and writes a small CSS patch that it has already tested by printing the page again.

![The workbench with a dashboard printed on A4. Numbered markers point at problems and a loupe magnifies a table that is cut off at the margin.](docs/images/workbench.png)

Print emulation in Chrome DevTools applies your print styles, but it has no pages. It cannot show a table row cut in half, a blank last sheet, or a status badge that vanishes because "Background graphics" is off by default.

## Try it

```sh
npx printloupe demo
```

This opens three sample documents that print badly: an invoice, a resume and a dashboard. Turn on **Preview with patch** to see the same dashboard after the generated CSS:

![The same dashboard with the patch applied: dark text on white, no navigation bar, and a table that fits the page.](docs/images/patched.png)

You need Node 22.13 or newer and a Chromium browser. printloupe looks for a Playwright Chromium of any version, then Chrome, then Edge. If it finds none:

```sh
npx playwright install chromium
```

## Inspect a page

```sh
npx printloupe invoice.html --watch
npx printloupe http://localhost:3000/invoices/42 --paper a4,letter --open
```

The workbench renders on A4, US Letter, US Legal or an 80 mm thermal roll, in both orientations and with four margin sizes. You can put A4 next to Letter, switch background graphics off, and leave single fixes out of the patch. With `--watch` it prints again when the HTML or any local file it loads changes.

Keys: `j` and `k` step through the findings, `l` toggles the loupe, `b` the background graphics, `p` the patch. If they get in the way, for example with speech input, untick **Single-key shortcuts** below the results. The browser remembers it.

## Check in CI

```console
$ npx printloupe check samples/invoice.html

A4 portrait, default margins: 3 pages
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
| `--json`, `--markdown` | Change what is printed to stdout. Both include the patch |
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

1. With background graphics on and off. These are the PDFs you see and download, and the pixels that differ are the lost backgrounds.
2. With an invisible frame that shows the real printable area, because an `@page` rule can override the margins you asked for.
3. With a unique background colour on every element. Backgrounds do not move page breaks, so the coloured rectangles in this PDF give the exact position of every element on every sheet.

[docs/design.md](docs/design.md) has the details.

## Limits

- Only Chromium. Firefox and Safari break pages differently.
- Content inside iframes is printed but not audited. Problems inside shadow roots are reported without a patch.
- Pages that need a login have to be reachable by the headless browser, for example through a local preview build.
- printloupe checks that a patch hides nothing and leaves no text or graphics hard to read, and says so if it does. A photo or a strong gradient behind the text can fool that check, so look at the sheets.
- It can darken text, generated content, form values and SVG labels. The lines and shapes of an SVG, a canvas and images keep their colours, so a light chart may need print colours of its own.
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
