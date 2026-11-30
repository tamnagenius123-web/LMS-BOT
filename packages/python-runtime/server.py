"""Private cell protocol for one disposable Linux container. The gateway owns authority."""
import contextlib
import json
import os
import select
import signal
import socket
import socketserver
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


# Wire bounds from packages/contracts/src/python.ts. Each source byte can
# occupy six bytes in escaped JSON; scope fields and framing are additional.
MAX_BYTES = 1_048_576
MAX_WIRE = 6 * MAX_BYTES + 16_384
MAX_SUMMARY = 4_000
SCOPE = ("tenantId", "userId", "taskId", "sessionId", "kernelId")


def valid_cell(cell):
    if not isinstance(cell, dict) or set(cell) != {*SCOPE, "cellId", "kernelEpoch", "source"}:
        return False
    for key in (*SCOPE, "cellId"):
        ref = cell[key]
        if (not isinstance(ref, str) or not ref or len(ref.encode("utf-16-le")) > 512
                or not all(c.isalnum() or c in "_.:/%-" for c in ref)):
            return False
    return (type(cell["kernelEpoch"]) is int and 0 <= cell["kernelEpoch"] < 2**53
            and isinstance(cell["source"], str) and 0 < len(cell["source"].encode()) <= MAX_BYTES)


def interpreter(channel, null_fd):
    namespace = {"__name__": "__main__"}
    while True:
        marker, fds, _, _ = socket.recv_fds(channel, 1, 2)
        if not marker or len(fds) != 2:
            return
        output_fd, reply_fd = fds
        with socket.socket(fileno=reply_fd) as reply, reply.makefile("rb") as source:
            os.dup2(output_fd, 1)
            os.dup2(output_fd, 2)
            os.close(output_fd)
            try:
                cell = source.read(MAX_BYTES + 1).decode("utf-8")
                exec(compile(cell, "<cell>", "exec"), namespace)
                outcome = b"C"
            except BaseException as error:
                os.write(2, (type(error).__name__[:120] + "\n").encode("utf-8", "replace"))
                outcome = b"R"
            finally:
                with contextlib.suppress(Exception):
                    sys.stdout.flush()
                    sys.stderr.flush()
                os.dup2(null_fd, 1)
                os.dup2(null_fd, 2)
            reply.sendall(outcome)


def run_cell(channel, source):
    # Each cell has fresh output descriptors. A background child holding an
    # old writer open cannot delay this receipt or write into the next one.
    with contextlib.ExitStack() as stack:
        output, writer = socket.socketpair()
        reply, worker_reply = socket.socketpair()
        for sock in (output, writer, reply, worker_reply):
            stack.enter_context(sock)
        deadline = time.monotonic() + 60
        reply.settimeout(60)
        socket.send_fds(channel, [b"C"], [writer.fileno(), worker_reply.fileno()])
        writer.close()
        worker_reply.close()
        reply.sendall(source.encode())
        reply.shutdown(socket.SHUT_WR)
        captured = bytearray()
        truncated = False

        def drain():
            nonlocal truncated
            data = output.recv(65_536)
            remaining = MAX_BYTES - len(captured)
            captured.extend(data[:remaining])
            truncated |= len(data) > remaining
            return bool(data)

        watches = [output, reply]
        while True:
            ready, _, _ = select.select(watches, [], [], max(0, deadline - time.monotonic()))
            if not ready or time.monotonic() >= deadline:
                raise TimeoutError
            if output in ready and not drain():
                watches.remove(output)
            if reply in ready:
                status = reply.recv(1)
                if status not in (b"C", b"R"):
                    raise ConnectionError("interpreter exited")
                output.setblocking(False)
                with contextlib.suppress(BlockingIOError):
                    while not truncated and drain():
                        pass
                break
    text = captured.decode("utf-8", "replace").encode("utf-16-le")
    # The TypeScript contract measures UTF-16 units, not Python code points.
    summary = text[:2 * MAX_SUMMARY].decode("utf-16-le", "ignore")
    return {"outcome": "completed" if status == b"C" else "raised",
            "capturedBytes": len(captured), "summary": summary,
            "truncated": truncated or len(text) > 2 * MAX_SUMMARY}


class KernelServer(ThreadingHTTPServer):
    # HTTPServer otherwise resolves its hostname during startup. This private
    # port has no use for DNS and must become ready with egress disabled.
    server_bind = socketserver.TCPServer.server_bind

    def __init__(self, channel):
        super().__init__(("0.0.0.0", 8080), Handler)
        self.channel = channel
        self.gate = threading.Lock()
        self.scope = None
        self.healthy = True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.send_response_only(204 if self.path == "/ready" and self.server.healthy else 404)
        self.end_headers()

    def do_POST(self):
        if self.path != "/cells":
            return self.empty(404)
        if not self.server.gate.acquire(blocking=False):
            return self.empty(409)
        try:
            if not self.server.healthy:
                return self.empty(503)
            lengths = self.headers.get_all("Content-Length", [])
            if len(lengths) != 1 or not lengths[0].isascii() or not lengths[0].isdecimal() or self.headers.get("Transfer-Encoding"):
                return self.empty(400)
            if len(lengths[0]) > 8 or int(lengths[0]) > MAX_WIRE:
                return self.empty(413)
            try:
                self.connection.settimeout(5)
                data = self.rfile.read(int(lengths[0]))
                if len(data) != int(lengths[0]):
                    return self.empty(400)
                cell = json.loads(data.decode("utf-8"))
                if not valid_cell(cell):
                    return self.empty(400)
            except (ValueError, RecursionError, OSError):
                return self.empty(400)
            scope = tuple(cell[key] for key in (*SCOPE, "kernelEpoch"))
            if self.server.scope not in (None, scope):
                return self.empty(409)
            self.server.scope = scope
            try:
                result = run_cell(self.server.channel, cell["source"])
            except (OSError, ValueError):
                # The gateway fences the epoch and destroys the whole container.
                self.server.healthy = False
                return self.empty(503)
            receipt = {key: cell[key] for key in (*SCOPE, "cellId", "kernelEpoch")}
            body = json.dumps({**receipt, **result, "nextKernelEpoch": cell["kernelEpoch"],
                               "auditIds": [], "outputRef": None}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        finally:
            self.server.gate.release()

    def empty(self, code):
        self.send_response_only(code)
        self.end_headers()


if __name__ == "__main__":
    # The control process never logs cells; uncaptured native/subprocess output
    # stays inside this container, including before the first admitted cell.
    null_fd = os.open(os.devnull, os.O_RDWR)
    for fd in (0, 1, 2):
        os.dup2(null_fd, fd)
    parent, child = socket.socketpair()
    if os.fork() == 0:
        parent.close()
        interpreter(child, null_fd)
        os._exit(0)
    child.close()
    signal.signal(signal.SIGCHLD, signal.SIG_IGN)
    KernelServer(parent).serve_forever()
