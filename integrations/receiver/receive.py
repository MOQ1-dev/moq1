#!/usr/bin/env python3
"""A tiny local receiver for trying the white-label app's webhook. Standard library only.

    python3 integrations/receiver/receive.py            # listens on 127.0.0.1:8787
    python3 integrations/receiver/receive.py --port 9000
    python3 integrations/receiver/receive.py --fail-first 2   # answer HTTP 500 twice, then accept

It prints every payload it gets and answers 204. It binds to 127.0.0.1 only, so nothing outside
this computer can reach it, and it writes nothing to disk. It keeps only the last 50 payloads in
memory (for tests) and forgets them when it stops. It allows cross-origin calls (CORS) because the
app runs on another port; a real receiver needs the same.
"""

from __future__ import annotations

import argparse
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

HOST = "127.0.0.1"  # never 0.0.0.0: this is a local test tool
MAX_BODY = 1_000_000  # bytes; larger posts are refused
MAX_KEPT = 50  # payloads held in memory
READ_TIMEOUT = 10  # seconds a client may stall on the socket
MAX_PATH_SHOWN = 80
SCHEMA = "moq1.session.v1"


def printable(text: str, limit: int = MAX_PATH_SHOWN) -> str:
    """Printable ASCII only (anything else becomes ?), cut to `limit`, so a request cannot
    inject terminal control sequences or flood the log."""
    safe = "".join(c if " " <= c <= "~" else "?" for c in text)
    return safe if len(safe) <= limit else safe[:limit] + "..."


class Receiver(ThreadingHTTPServer):
    """The server, holding what the handler needs to share."""

    def __init__(self, address: tuple[str, int], fail_first: int = 0) -> None:
        super().__init__(address, Handler)
        self.fail_remaining = fail_first
        self.received: list[dict[str, Any]] = []
        self.lock = threading.Lock()

    def keep(self, payload: dict[str, Any]) -> None:
        with self.lock:
            self.received.append(payload)
            del self.received[:-MAX_KEPT]

    def should_fail(self) -> bool:
        with self.lock:
            if self.fail_remaining > 0:
                self.fail_remaining -= 1
                return True
            return False


class Handler(BaseHTTPRequestHandler):
    server: Receiver
    timeout = READ_TIMEOUT  # applied to the socket: a stalled client cannot hold a thread forever

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "content-type")
        self.send_header("Access-Control-Max-Age", "600")

    def _reply(self, status: int, text: str = "") -> None:
        body = text.encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_OPTIONS(self) -> None:  # noqa: N802 (name set by http.server)
        self._reply(204)

    def do_POST(self) -> None:  # noqa: N802 (name set by http.server)
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = -1
        if length < 0 or length > MAX_BODY:
            self._reply(413, "body too large or length missing")
            return
        try:
            payload = json.loads(self.rfile.read(length))
        except OSError:  # includes the read timeout: drop the connection quietly
            self.close_connection = True
            return
        except ValueError:
            self._reply(400, "body is not JSON")
            return
        if not isinstance(payload, dict) or payload.get("schema") != SCHEMA:
            print(f"! ignored a post to {printable(self.path)}: not a {SCHEMA} payload")
            self._reply(400, f"expected schema {SCHEMA}")
            return
        if self.server.should_fail():
            event, ident = printable(str(payload.get("event"))), printable(str(payload.get("id")))
            print(f"! answering 500 to {event} {ident} (--fail-first)")
            self._reply(500, "simulated failure")
            return
        self.server.keep(payload)
        event, ident = printable(str(payload.get("event"))), printable(str(payload.get("id")))
        print(f"-- {event} {ident} (POST {printable(self.path)})")
        print(json.dumps(payload, indent=2))  # json escapes control characters
        self._reply(204)

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return  # the payload print above is the log


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Print webhook payloads from the MOQ1 app.")
    parser.add_argument("--port", type=int, default=8787, help="port to listen on (default 8787)")
    parser.add_argument(
        "--fail-first",
        type=int,
        default=0,
        metavar="N",
        help="answer HTTP 500 to the first N posts, to see the app's outbox and retry",
    )
    args = parser.parse_args(argv)
    server = Receiver((HOST, args.port), args.fail_first)
    print(f"Listening on http://{HOST}:{server.server_port}/ (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
