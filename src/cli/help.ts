const BROWSER_OPTIONS = `  --browser <path>      Use this Chromium, Chrome or Edge instead of searching for one
  --no-sandbox          Run Chromium without its sandbox, for containers that need it.
                        Only for pages you trust. PRINTLOUPE_NO_SANDBOX=1 does the same`;
const PAGE_OPTIONS = `  --paper <list>        a4, letter, legal, thermal. Separate several with commas (default: a4)
  --landscape           Turn the sheet sideways
  --margins <size>      none, narrow, default, wide (default: default)
${BROWSER_OPTIONS}`;

const TOPICS = {
  inspect: `Usage: printloupe [inspect] <url-or-html-file> [options]

Opens the print workbench: real sheets, findings and a patch you can preview.

Options:
${PAGE_OPTIONS}
  -w, --watch           Render again when a local file the page uses changes
  -p, --port <number>   Port to listen on (default: 4747, or the next free one)
  -o, --open            Open the workbench in your browser
`,
  check: `Usage: printloupe check <url-or-html-file> [options]

Audits the printed page and sets the exit code.
0: passed, 1: findings at the --fail-on level or above, 2: could not run.

Options:
${PAGE_OPTIONS}
  --fail-on <level>     error or warn (default: error)
  --json                Print the full result as JSON
  --markdown            Print a report for a pull request comment
  --html <file>         Write a report with the rendered sheets
  --pdf <file>          Write the PDF, one file per paper
`,
  demo: `Usage: printloupe demo [options]

Opens the workbench with four sample documents that print badly.

Options:
  --no-open             Do not open a browser
  -p, --port <number>   Port to listen on (default: 4747, or the next free one)
${BROWSER_OPTIONS}
`,
  mcp: `Usage: printloupe mcp [options]

Runs an MCP server on stdin and stdout, so an AI assistant can check pages.
Started by the assistant, not by hand.

Options:
  --root <folder>       Only open files in this folder (default: the working folder)
  --allow-remote        Also open pages on other hosts, not just this computer
${BROWSER_OPTIONS}
`,
};

export function helpText(topic: keyof typeof TOPICS | null): string {
  if (topic) return TOPICS[topic];
  return `printloupe shows how Chromium really prints a page, and what to fix.

Usage:
  printloupe <url-or-html-file>         Open the print workbench
  printloupe check <url-or-html-file>   Audit from the terminal or CI
  printloupe demo                       Try it on four sample documents
  printloupe mcp                        Let an AI assistant check pages over MCP

Run printloupe <command> --help for the options.
`;
}
