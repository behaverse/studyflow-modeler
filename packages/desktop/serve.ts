import { createReadStream, existsSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';

import { MODIFIED_HEADER } from '@core/served';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.studyflow': 'text/yaml; charset=utf-8',
  '.bpmn': 'application/xml',
  '.xml': 'application/xml',
};

/** As a static host resolves it: `/app` as `app.html`, a directory as its `index.html`, nothing outside `root`. */
export function resolveFile(root: string, urlPath: string): { file: string } | { redirect: string } | undefined {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return undefined; // a malformed escape (/%E0%A4%A): not found, rather than a URIError that ends the server
  }
  const file = path.resolve(root, `.${rel}`);
  if (file !== root && !file.startsWith(root + path.sep)) return undefined;
  const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
  if (isFile(file)) return { file };
  // Not for the root itself, whose `.html` is the file beside it.
  if (file !== root && isFile(`${file}.html`)) return { file: `${file}.html` };
  if (isFile(path.join(file, 'index.html'))) {
    // An index's relative assets need its directory's slash. The location is the path under root, re-encoded: the
    // request's `//evil.com/%2e%2e%2frun` would leave the origin, and a newline or non-Latin-1 char in a header throws.
    const location = file.slice(root.length).split(path.sep).map(encodeURIComponent).join('/');
    return rel.endsWith('/') ? { file: path.join(file, 'index.html') } : { redirect: `${location}/` };
  }
  return undefined;
}

/** A file anywhere on disk, read afresh per request, or text that a DELETE forgets through `forget`. */
export type Served = string | { text: string; type: string; forget?: () => void };

/** Host refuses a rebound DNS name, Origin another site's page; a browser always sends Origin with a PUT, POST or DELETE. */
function fromOwnPage(request: IncomingMessage, server: Server): boolean {
  const address = server.address();
  if (typeof address !== 'object' || !address) return false;
  const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
  const own = [`${host}:${address.port}`, `localhost:${address.port}`];
  const origin = request.headers.origin;
  return own.includes(request.headers.host ?? '') && (origin === undefined || origin === `http://${request.headers.host}`);
}

/** In place, so the file keeps its name, its format and its inode. */
function writeServed(file: string, request: IncomingMessage, response: ServerResponse): void {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', () => {
    try {
      writeFileSync(file, Buffer.concat(chunks));
      response.writeHead(204, { [MODIFIED_HEADER]: String(statSync(file).mtimeMs) }).end();
    } catch (err) {
      response.writeHead(500, { 'content-type': 'text/plain' }).end(err instanceof Error ? err.message : String(err));
    }
  });
}

/** A PUT writes a file of `files` back, a POST tells `opened`; `files` is read per request, so it may change while the
 * server runs. */
export function serveUi(
  root: string,
  host = '127.0.0.1',
  port = 0,
  files: Record<string, Served> = {},
  opened: (file: string) => void = () => {},
): Promise<Server> {
  root = path.resolve(root);
  const server = createServer((request, response) => {
    const urlPath = (request.url ?? '/').split('?')[0];
    const extra = files[urlPath];
    const { method } = request;
    if (method === 'PUT' || method === 'POST' || method === 'DELETE') {
      const done = () => { request.resume(); response.writeHead(204).end(); };
      if (!fromOwnPage(request, server)) response.writeHead(403, { 'content-type': 'text/plain' }).end('Not writable');
      else if (method === 'PUT' && typeof extra === 'string') writeServed(extra, request, response);
      else if (method === 'POST' && typeof extra === 'string') { opened(extra); done(); }
      else if (method === 'DELETE' && typeof extra === 'object' && extra.forget) { extra.forget(); done(); }
      else response.writeHead(403, { 'content-type': 'text/plain' }).end('Not writable');
      return;
    }
    if (extra !== undefined && typeof extra !== 'string') {
      response.writeHead(200, { 'content-type': extra.type }).end(extra.text);
      return;
    }
    const hit = extra !== undefined ? { file: extra } : resolveFile(root, urlPath);
    if (!hit) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      return;
    }
    if ('redirect' in hit) {
      response.writeHead(301, { location: hit.redirect }).end();
      return;
    }
    response.setHeader('content-type', MIME[path.extname(hit.file)] ?? 'application/octet-stream');
    if (extra !== undefined) {
      try {
        response.setHeader(MODIFIED_HEADER, String(statSync(hit.file).mtimeMs));
        response.setHeader('cache-control', 'no-store');
      } catch { /* gone: the read below answers 404 */ }
    }
    createReadStream(hit.file)
      .on('error', () => {
        // Gone since it was found (renamed in Finder, dist/ rebuilt): 404, not an unhandled 'error' that ends the
        // server. Once the headers are out, cut it short.
        if (response.headersSent) response.destroy();
        else response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
      })
      .pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}
