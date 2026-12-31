# printloupe v0.1.0 design

Source of intent: [`PROJECT_BRIEF.md`](../PROJECT_BRIEF.md). This document records how it gets built and why.

## Intent

Developers who ship invoices, resumes and reports as HTML cannot see how Chromium paginates them until someone prints one. printloupe shows the real sheets, points at what broke with measurements, and hands over a small `@media print` patch that has been re-rendered to prove it works. The same audit runs in CI.

**Non-goals for 0.1.0:** Firefox and WebKit pagination, editing source files in place, PDF/UA checks, a hosted service, config files.

**Anti-goals:** guessing at page breaks from CSS, injecting a pagination runtime, reporting a fix as working without rendering it.

## Approaches considered

1. **Slice a print-emulated screenshot at page-height intervals.** Simple, and wrong: it ignores fragmentation, repeated headers, `@page`, and Chromium's shrink-to-fit.
2. **Correlate PDF text with DOM text.** Uses the real PDF, but repeated strings are ambiguous and boxes without text cannot be located.
3. **Colour probe (chosen).** Print the page a second time with every element's background set to a unique colour. Backgrounds do not affect layout, so the page breaks are the same, and the PDF now contains one vector rectangle per element fragment per page. Reading them back gives exact positions for every element.

A spike against Chromium 160 confirmed approach 3 and found four behaviours the audit has to respect:

- Overflowing content first shrinks the whole document, down to 50%, and is clipped only past that.
- `@page { margin }` in the page's CSS overrides the margins passed to `page.pdf()`.
- `position: fixed` elements repeat on every page, so one full-size fixed sentinel measures the printable box and a 100px one measures the scale.
- Giving a body row `display: table-header-group` breaks column alignment. A table with no `<thead>` needs a markup change, so printloupe says that and generates no CSS.

## Pipeline

One fresh browser page per paper configuration:

1. Load the target with transitions switched off, move animations that end to their last frame, and remove those that never end. For a preview, append the patch, or the CSS written in the workbench, as the last stylesheet.
2. Print with background graphics on, then off. These two PDFs are what the user sees and downloads. The ink coverage of a sheet is the mean of `255 - luma` (Rec. 709) over its pixels, as a whole percent, once for each PDF.
3. Print the sentinels to learn the printable box and scale.
4. Set the viewport to the printable size under print media and record facts about every element.
5. Restore the viewport, paint the probe colours, print again, and read the fragments.
6. Run the rules over facts, fragments and page pixels.

If the probe PDF has a different page count from the real one, a script reacted to the resize. The result carries a notice that finding positions are approximate, and the UI and reports show it.

## Rules

| Rule | Severity | Evidence |
| --- | --- | --- |
| `trailing-blank-page` | error | Last page has no ink outside repeated fixed elements, or its content covers 5% or less of the printable height |
| `horizontal-overflow` | error, or warn when Chromium shrinks to fit | Fragment past the printable right edge, element missing from the PDF, clipped scroll container, or scale below 100% |
| `split-element` | error for rows, figures and signature blocks; warn for cards | Fragments on two pages although the element takes up at most 60% of one, whatever its kind. A cut card stands for the cards and figures inside it. A row or signature block in it is reported as well, as its own error |
| `orphan-heading` | warn | Heading's last fragment is on an earlier page than the next content, and the author asked for no page break between them, with a break property or another named page |
| `missing-thead-repeat` | warn | Body rows on a page where no header fragment was painted |
| `background-loss` | warn | Pixels under the element change between the two PDFs |
| `fixed-chrome-leak` | warn, or info for a fixed element that covers nothing and is not interactive | Fixed, sticky, navigation or button elements painted in the PDF, with overlaps counted |
| `paper-size-parity` | warn from one page to several, otherwise info | A4 and Letter page counts |
| `dark-ink-bomb` | warn | 35% or more of a page's pixels are dark, and an element with a dark background colour or gradient covers at least 20% of the sheet. The page background counts as the whole sheet |

Findings are grouped by rule and selector, with one location per fragment.

A fix that hides an element or undoes its layout uses a shared selector only when every match has the problem or no box at all. Otherwise it names the tag with the class, or the path to that one element. The same goes for every colour the `dark-ink-bomb` fix sets: text on a surface that turns white becomes dark when it would fall below 4.5:1, also when it takes its colour from a wrapper, and a badge that keeps its background keeps its text colour. Generated content and SVG labels follow the same rules, and a label on a shape of its own keeps its colour. Elements inside a shadow root get advice and no fix, because a page stylesheet cannot reach them.

## Verifying the patch

`check` and the workbench print the page again with the patch. The summary says how many findings are cleared, which problems only exist with the patch, which content printed before and is now missing, and which text or graphics the patch makes hard to read. For text, form values, generated content and SVG labels, that last check compares the colour with the pixels printed around it, or with a background of its own, and reports a contrast below 4.5:1 that was clearly better before. For an SVG, canvas, image, video or frame it compares the printed pixels before and after, and reports parts that stood out and now sink into the new background. Thin strokes in a canvas or image may be letters, so they need 2.5:1. Lines in an SVG need 1.6:1 and wide shapes 1.3:1, so a bright chart on white is not reported. The summary says "all of them" only when nothing was added, lost or made unreadable. Interface elements that the audit asked to hide do not count as lost.

CSS written in the workbench goes through the same print, audit and comparison. It takes the place of the generated patch, and changing a fix or pressing Reset returns to that patch.

## Decisions

- **Browser:** `playwright-core`, so installing printloupe downloads no browser. Lookup order: `--browser` or `PRINTLOUPE_BROWSER`, the matching Playwright build, any other installed Playwright Chromium (newest first), Chrome, Edge. Failure lists every place checked and the command that fixes it.
- **PDF engine:** `@embedpdf/pdfium` (MIT). It is Chrome's PDF engine compiled to WebAssembly, has no native build step, and exposes page objects as well as rasterising. MuPDF is AGPL. pdf.js needs a native canvas.
- **Runtime dependencies:** those two, plus `@modelcontextprotocol/server` and `zod` for the MCP server. Only `printloupe mcp` loads the last two. The SDK is version 2, because version 1 also installs Express and Hono. Arguments use `node:util`, watching uses `node:fs`, PNG encoding uses `node:zlib`.
- **Papers:** A4, Letter, Legal, and an 80 x 200 mm slice for thermal rolls, which ignores landscape.
- **Margins:** none 0, narrow 5 mm, default 10 mm, wide 25 mm. On the thermal roll 0, 2, 4 and 8 mm. If `@page` overrides them on any side, turns the sheet, or sets a page size of its own, the result says so.
- **Exit codes:** 0 pass, 1 findings at or above `--fail-on` (default `error`), 2 usage or runtime failure.
- **Server:** binds to `127.0.0.1`, rejects foreign `Host` headers and requests from other sites, and never accepts a target from a request. A link from another site may still open the workbench page. `pnpm dev:ui` passes on requests from its own page only, and leaves any other origin for the server to refuse.
- **Custom CSS:** `POST /api/preview` takes `{ without?: string[], css?: string }`, and `css` wins. Other shapes get 400, and CSS over 64 KB of UTF-8 gets 413. The MCP tools have the same limit. The CSS is only added to the page being printed and never written to a file. It is a constructed stylesheet, so Chromium ignores `@import` in it.
- **Sandbox:** Chromium keeps its sandbox, which Playwright turns off by default. `--no-sandbox` or `PRINTLOUPE_NO_SANDBOX=1` gives it up for containers.
- **Reports get shared:** they name the target without credentials and without local folders, and terminal, Markdown and HTML output drop control codes and text direction overrides that came from the page. JSON and selectors keep them as escapes.
- **Deadline:** one capture may take 120 seconds, and so may checking a patch for lost content. After that the run ends with an error, so a script that never stops cannot hang CI.
- **Watch:** watches the local files Chromium actually requested, not a glob. Files in folders that do not exist are skipped.
- **Render cache:** the server keeps the last 24 renders. When a sheet on screen is no longer among them, or printloupe was restarted, the workbench renders the page again.
- **Layout:** `tsc` builds the Node side and Vite builds a Preact workbench into `dist/workbench`.

## MCP server

`printloupe mcp` speaks the Model Context Protocol on stdin and stdout. It is a thin consumer of `Session`, like the CLI and the workbench.

- **Tools:** `check_print` audits and returns the tested patch, `try_css` compares the page with and without given CSS, and `view_sheet` returns one sheet as a PNG with 1500 pixels on its longer side. All three are read-only. The model edits the stylesheet with its own tools, so the user sees and approves that change where they always do.
- **Text, not JSON:** the results are the terminal report without colours. The JSON holds the position of every fragment, which costs a model context and helps it little. At most 40 findings are listed, shared by the papers and taken from every rule in turn, so one common problem does not hide the rest. Long lines are cut and a patch over 16 KB is left out, because nothing limits the names a page can use.
- **Always fresh:** every call prints again, because the file has usually just been edited. One browser is kept for all calls. It starts with the first call, and again if it has died.
- **What it may open:** a model can be talked into opening something by the text it reads. So files have to be inside `--root`, after following links, and pages have to be on this computer unless `--allow-remote` is given. A path is compared before the disk is touched, because looking up a Windows network path already contacts its server.
- **What the page may open:** the same limits hold in the browser for local files and for every document, so for frames and redirects too. They are checked before a request is sent. Playwright follows redirects without asking its routes, so a DevTools session pauses each one. There is one exception: a frame of another site can run in a process of its own, where that session does not see a redirect. The request goes out, and the whole result is refused. Popups load nothing. The result says how many files and frames are missing, counting each address once. A page still loads its own images, styles and scripts from the web, as it does everywhere else.
- **Cancelling:** when the client cancels a call or stops waiting for it, the page is closed instead of running into the deadline.
- **Errors** come back as tool results, so the model can read them and correct its call.

## Workbench direction

Reading this as: a precision inspection tool for front-end developers, in a DevTools-density language borrowed from a print shop's proofing booth, dial ENERGY 1 / RHYTHM 2 / MOTION 1.

- **Colour:** surfaces are strictly neutral greys, because a proofing booth surround must not tint the sheet. Grayscale filters the prints and the loupe only, so markers and controls keep their colours. The three signals are process inks: cyan for interaction and selection, magenta for errors, yellow for warnings. Black is text.
- **Type:** Libre Franklin, after the jobbing face American print shops ran for a century. It is compact, readable at 12px and has tabular figures. System monospace appears only for selectors and CSS.
- **Focal point:** the sheets. Panels are flat, and only the sheets cast a shadow because they are the only physical object on screen.
- **Motif:** crop marks at sheet corners, a dashed printable-area guide, and the loupe: a circular magnifier over the real PDF raster. It works from the pointer or the arrow keys.
- **Compare:** the original and the patched print lie on one sheet, split by a line of process cyan, because a difference shows best in the same place. Each sheet has its own divider, a slider that takes the pointer, the arrow keys (1%, or 10% with Shift), Home and End. "Before" and "After" stand in the margin above the sheet, so they never cover the print. A page that only one print has faces an empty dashed sheet, "Removed by patch" or "Added by patch".
- **Print CSS:** a plain textarea in the system monospace, always open below the fixes, because the patch is a starting point. The heading changes to "Custom print CSS" and the fixes go quiet while they are not in use.
- **Ink:** a caption below each sheet and an average before and after in the patch panel. Both follow the background graphics switch.
- **Motion:** state changes only. Nothing loops.
- **Theme:** light and dark, following the system until the user picks one.
- **Shortcuts:** single letters, listed below the results with a switch to turn them off (WCAG 2.1.4). Escape and the loupe's arrow keys always work.
- **States:** rendering, failed with retry, no findings, no fixes, server disconnected, CSS not applied yet, CSS too large, CSS that fails to print, patch that hides content or makes text or graphics hard to read.
- **Samples:** each one opens on the papers that show its problem, so the resume compares A4 with US Letter and the receipt is on the thermal roll. Papers the user picked stay when switching samples.
- **Toolbar:** one row from 1280px up. The paper outlines give way first.
- **Small screens:** controls wrap, then sheets, findings and patch stack in that order.

```
+----------------------------------------------------------------------+
| printloupe   invoice.html                     Download PDF   Theme   |
| [A4|Letter|Legal|80mm|Both] [Portrait|Landscape] [Margins] [BG][Gray]|
+-----------------------------------------------+----------------------+
|  grey surround                                | Findings             |
|     +------+---+  +------+---+                |  # split-element     |
|     |before|aft|  |before|aft|                |  ^ orphan-heading    |
|     |     [|]  |  |     [|]  |                +----------------------+
|     +------+---+  +------+---+                | Print patch          |
|      1 of 2 - 5% to 5% ink                    |  [Orig|Compare|Patch]|
|                                               |  [x] each fix        |
|                                               |  Print CSS textarea  |
|                                               |  Apply  Copy  Reset  |
+-----------------------------------------------+----------------------+
```

There is no logo. The product name is set as text until the owner supplies one.
