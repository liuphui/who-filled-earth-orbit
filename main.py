import functools
import os
import sys
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

SITE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), sys.argv[1] if len(sys.argv) > 1 else "site")
HOST, PORT = "localhost", 8000

if __name__ == "__main__":
    if not os.path.exists(os.path.join(SITE_DIR, "data", "sats.js")):
        print("site/data/sats.js not found - run `python preprocess_satellites.py` first.")
    handler = functools.partial(SimpleHTTPRequestHandler, directory=SITE_DIR)
    with ThreadingHTTPServer((HOST, PORT), handler) as httpd:
        url = f"http://{HOST}:{PORT}/"
        print(f"Serving {SITE_DIR} at {url}  (Ctrl+C to stop)")
        webbrowser.open(url)
        httpd.serve_forever()
