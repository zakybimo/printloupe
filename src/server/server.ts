import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LARGEST_CSS, type PreviewRequest, type WorkbenchState } from '../core/api.js';
import { UserError } from '../core/errors.js';
import { parseMargins, parsePapers } from '../core/paper.js';
import { encodePng } from '../pdf/png.js';
import type { AuditRequest, Session } from '../session.js';
import { VERSION } from '../version.js';
import { Views, type WorkbenchDocument } from './views.js';
import { FileWatcher } from './watch.js';

export interface WorkbenchOptions {
  session: Session;
  documents: WorkbenchDocument[];
  initial: WorkbenchState['initial'];
  /** Null picks the first free port. */
  port: number | null;
  firstPort?: number;
  watch: boolean;
  staticDir?: string;
}

export interface Workbench {
  url: string;
  close(): Promise<void>;
}

const HOST = '127.0.0.1';
const FIRST_PORT = 4747;
const PORTS_TO_TRY = 20;
const LARGEST_SCALE = 4;
const LARGEST_BODY = 1_000_000;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function startWorkbench(options: WorkbenchOptions): Promise<Workbench> {
  const { session, documents, initial } = options;
  const staticDir = resolve(options.staticDir ?? fileURLToPath(new URL('../workbench', import.meta.url)));
  const listeners = new Set<ServerResponse>();
  const watcher = options.watch ? new FileWatcher(() => refresh()) : null;
  const views = new Views(session, (files) => watcher?.add(files));

  const refresh = () => {
    views.invalidate();
    for (const listener of listeners) listener.write('event: reload\ndata: {}\n\n');
  };

  const server = createServer((request, response) => {
    route(request, response).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : error instanceof UserError ? 400 : 500;
      sendJson(response, status, { error: error instanceof Error ? error.message : String(error) });
    });
  });

  async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // A foreign Host header means DNS rebinding: another site trying to read local documents.
    const origin = trustedOrigin(request.headers.host, (server.address() as AddressInfo).port);
    if (!origin) throw new HttpError(403, 'Unknown host.');
    if (request.headers.origin && request.headers.origin !== origin) throw new HttpError(403, 'Requests from other sites are refused.');

    const url = parseAddress(request.url ?? '/', origin);
    // A link from another site may open the workbench. Anything else from there could make it render over and over.
    const opensPage = request.headers['sec-fetch-mode'] === 'navigate' && !url.pathname.startsWith('/api/');
    if (request.headers['sec-fetch-site'] === 'cross-site' && !opensPage) throw new HttpError(403, 'Requests from other sites are refused.');
    if (request.method === 'POST' && url.pathname === '/api/refresh') {
      refresh();
      return sendJson(response, 200, {});
    }
    if (request.method === 'POST' && url.pathname === '/api/preview') {
      const { without = [], css } = await readPreviewRequest(request);
      return sendJson(response, 200, await views.preview(findDocument(url.searchParams), auditRequest(url.searchParams), without, css));
    }
    if (request.method !== 'GET') throw new HttpError(405, 'Method not allowed.');
    if (!url.pathname.startsWith('/api/')) return sendStatic(response, url.pathname);

    const query = url.searchParams;
    switch (url.pathname) {
      case '/api/state':
        return sendJson(response, 200, {
          version: VERSION,
          browser: session.browserName,
          watching: watcher !== null,
          documents: documents.map(({ slug, title, summary, papers = initial.papers }) => ({ slug, title, summary, papers })),
          initial,
        } satisfies WorkbenchState);
      case '/api/events':
        return subscribe(request, response);
      case '/api/view':
        return sendJson(response, 200, await views.view(findDocument(query), auditRequest(query)));
    }
    return sendRender(response, url);
  }

  function findDocument(query: URLSearchParams): WorkbenchDocument {
    const document = documents.find(({ slug }) => slug === query.get('doc'));
    if (!document) throw new HttpError(404, 'No such document.');
    return document;
  }

  async function sendRender(response: ServerResponse, url: URL): Promise<void> {
    const match = /^\/api\/render\/([\w-]+)\/(\w+)(?:\/(\d+)\.png|\.pdf)$/.exec(url.pathname);
    if (!match) throw new HttpError(404, 'Not found.');
    const [, id, paper, page] = match;
    const stored = views.find(id!);
    const render = stored?.audit.renders.find(({ inspection }) => inspection.setup.paper === paper);
    if (!stored || !render) throw new HttpError(404, 'This render has expired. Reload the page.');
    const pdf = render.capture.pdf[url.searchParams.get('bg') === 'off' ? 'off' : 'on'];

    if (page === undefined) {
      const name = `${stored.document.slug}-${paper}.pdf`;
      return send(response, 200, pdf, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"` });
    }
    if (Number(page) < 1 || Number(page) > render.inspection.sheets.length) throw new HttpError(404, `There is no page ${page}.`);
    const scale = Number(url.searchParams.get('scale') ?? 2);
    if (!(scale > 0 && scale <= LARGEST_SCALE)) throw new HttpError(400, `Use a scale above 0 and up to ${LARGEST_SCALE}.`);
    const png = await encodePng(session.engine.rasterize(pdf, Number(page), scale));
    return send(response, 200, png, { 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000, immutable' });
  }

  async function sendStatic(response: ServerResponse, pathname: string): Promise<void> {
    const file = join(staticDir, pathname === '/' ? 'index.html' : decode(pathname));
    const body = file.startsWith(staticDir + sep) ? await readFile(file).catch(() => null) : null;
    if (!body) throw new HttpError(404, 'Not found.');
    const headers: Record<string, string> = { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' };
    if (extname(file) === '.html') {
      headers['content-security-policy'] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'";
    }
    send(response, 200, body, headers);
  }

  function subscribe(request: IncomingMessage, response: ServerResponse): void {
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    response.write('retry: 1000\n\n');
    listeners.add(response);
    request.on('close', () => listeners.delete(response));
  }

  await listen(server, options.port, options.firstPort ?? FIRST_PORT);
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://${HOST}:${port}/`,
    close: () => {
      watcher?.close();
      const closed = new Promise<void>((done) => server.close(() => done()));
      server.closeAllConnections();
      return closed;
    },
  };
}

/** The origin of the workbench as the browser spells it, or null when the Host header names another site. */
export function trustedOrigin(host: string | undefined, port: number): string | null {
  const name = [HOST, 'localhost'].find((known) => host === `${known}:${port}` || (port === 80 && host === known));
  return name ? new URL(`http://${name}:${port}`).origin : null;
}

/** Travels in the body, because hundreds of selectors or a stylesheet do not fit in an address. */
async function readPreviewRequest(request: IncomingMessage): Promise<PreviewRequest> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= LARGEST_BODY) chunks.push(chunk);
  }
  if (size > LARGEST_BODY) throw new HttpError(413, 'This request is too large.');
  const body = parseJson(Buffer.concat(chunks).toString());
  if (!isPreviewRequest(body)) throw new HttpError(400, 'Send the fixes to leave out as {"without": []}, or your own CSS as {"css": ""}.');
  if (body.css !== undefined && Buffer.byteLength(body.css) > LARGEST_CSS) throw new HttpError(413, `Print CSS can be up to ${LARGEST_CSS / 1024} KB.`);
  return body;
}

function isPreviewRequest(body: unknown): body is PreviewRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return false;
  const { without, css } = body as Record<string, unknown>;
  const listsIds = without === undefined || (Array.isArray(without) && without.every((id) => typeof id === 'string'));
  return listsIds && (css === undefined || typeof css === 'string');
}

/** Undefined for text that is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function parseAddress(address: string, base: string): URL {
  try {
    return new URL(address, base);
  } catch {
    throw new HttpError(400, 'This address is not valid.');
  }
}

function decode(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    throw new HttpError(400, 'This address is not valid.');
  }
}

function auditRequest(query: URLSearchParams): AuditRequest {
  const orientation = query.get('orientation') ?? 'portrait';
  if (orientation !== 'portrait' && orientation !== 'landscape') throw new HttpError(400, 'Use portrait or landscape.');
  return { papers: parsePapers(query.get('papers') ?? ''), orientation, margins: parseMargins(query.get('margins') ?? 'default') };
}

async function listen(server: Server, port: number | null, firstPort: number): Promise<void> {
  const ports = port === null ? [...Array.from({ length: PORTS_TO_TRY }, (_, i) => firstPort + i), 0] : [port];
  for (const candidate of ports) {
    if (await tryListen(server, candidate)) return;
  }
  throw new UserError(`Port ${port} is already in use. Pick another one with --port.`);
}

function tryListen(server: Server, port: number): Promise<boolean> {
  return new Promise((done, fail) => {
    const onError = (error: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      if (error.code === 'EADDRINUSE' || error.code === 'EACCES') done(false);
      else fail(error);
    };
    const onListening = () => {
      server.off('error', onError);
      done(true);
    };
    server.once('error', onError).once('listening', onListening).listen(port, HOST);
  });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  send(response, status, JSON.stringify(body), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
}

function send(response: ServerResponse, status: number, body: string | Uint8Array, headers: Record<string, string>): void {
  response.writeHead(status, { 'x-content-type-options': 'nosniff', ...headers }).end(body);
}
