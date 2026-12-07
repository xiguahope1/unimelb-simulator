#!/usr/bin/env python3
"""Tiny local dev server: like `python3 -m http.server`, but the browser never caches (edits show on reload),
it serves the preview assets and accepts snapshots from the local browser.

  python3 tools/serve.py [port]        # defaults to 127.0.0.1:5390
  python3 tools/serve.py [port] --lan  # allows phones on the local network

toolkit.snap('name') in the page POSTs a PNG to /__snap/name.png and this server writes it to .snaps/name.png,
so a coding agent can open and look at what it rendered. Only same-host requests may post (blocks other sites).
"""
import argparse, functools, http.server, os
from pathlib import PurePosixPath
from urllib.parse import unquote, urlsplit

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
PORT = 5390


class PreviewServer(http.server.ThreadingHTTPServer):
    request_queue_size = 64


class Handler(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def send_head(self):
        # A LAN preview serves the game assets only, even if the workspace contains other files.
        parts = PurePosixPath(unquote(urlsplit(self.path).path)).parts
        if parts == ('/',):
            self.path = '/index.html'
        elif parts != ('/', 'index.html') and (
            len(parts) < 3 or parts[1] not in {'src', 'vendor', 'data'}
            or any(p.startswith('.') or '\\' in p for p in parts[2:])
            or PurePosixPath(parts[-1]).suffix not in {'.js', '.css', '.json'}
        ):
            return self.send_error(404)
        return super().send_head()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_POST(self):
        self.close_connection = True
        ok = (f'localhost:{PORT}', f'127.0.0.1:{PORT}')
        origin = self.headers.get('Origin')
        if self.headers.get('Host') not in ok or (origin and origin.split('://')[-1] not in ok):
            return self.send_error(403)
        name = os.path.basename(self.path)
        if not self.path.startswith('/__snap/') or not name.endswith('.png'):
            return self.send_error(404)
        size = int(self.headers.get('Content-Length', 0))
        if size > 50_000_000: return self.send_error(413)
        os.makedirs(os.path.join(ROOT, '.snaps'), exist_ok=True)
        with open(os.path.join(ROOT, '.snaps', name), 'wb') as f: f.write(self.rfile.read(size))
        self.send_response(204)
        self.send_header('Connection', 'close')
        self.end_headers()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('port', nargs='?', type=int, default=PORT)
    parser.add_argument('--lan', action='store_true', help='also accept connections from devices on the local network')
    args = parser.parse_args()
    PORT = args.port
    address = '0.0.0.0' if args.lan else '127.0.0.1'
    print(f'serving {os.path.abspath(ROOT)} on {address}:{PORT}', flush=True)
    PreviewServer((address, PORT), functools.partial(Handler, directory=ROOT)).serve_forever()
