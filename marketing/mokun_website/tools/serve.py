"""Local preview server for the website that tells the browser never to cache.

python3's plain http.server sends no Cache-Control, so Firefox and Safari keep CSS, scripts,
the icon sprite and images by heuristic caching, and even a reload can show an old page.
Run from the repo root:

    python3 marketing/mokun_website/tools/serve.py          # http://localhost:8091
    python3 marketing/mokun_website/tools/serve.py 8092     # another port
"""

import functools
import http.server
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8091
    handler = functools.partial(NoCacheHandler, directory=str(SITE))
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        print(f"Serving {SITE} at http://localhost:{port}/ (no caching)")
        server.serve_forever()


if __name__ == "__main__":
    main()
