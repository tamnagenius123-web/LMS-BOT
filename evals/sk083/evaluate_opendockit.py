"""Offline fixture evaluation; no server, model, OCR or child process."""

import hashlib
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

def offline(event, _arguments):
    if event in {"socket.connect", "socket.getaddrinfo", "socket.gethostbyname",
                 "subprocess.Popen", "os.system", "os.posix_spawn"}:
        raise RuntimeError(f"unexpected online/process operation: {event}")

sys.addaudithook(offline)
from opendockit import convert_file


class Cells(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.row = -1
        self.col = 0
        self.used = set()
        self.cells = []
        self.cell = None
        self.tables = 0

    def handle_starttag(self, tag, attrs):
        if tag == "table":
            self.tables += 1
        if tag == "tr":
            self.row += 1
            self.col = 0
        if tag not in {"th", "td"}:
            return
        while (self.row, self.col) in self.used:
            self.col += 1
        attrs = dict(attrs)
        rs = int(attrs.get("rowspan", "1"))
        cs = int(attrs.get("colspan", "1"))
        assert 0 < rs <= 1000 and 0 < cs <= 1000
        for r in range(self.row, self.row + rs):
            for c in range(self.col, self.col + cs):
                assert (r, c) not in self.used
                self.used.add((r, c))
        self.cell = {"row": self.row, "col": self.col, "rowSpan": rs,
                     "colSpan": cs, "header": tag == "th", "text": ""}

    def handle_data(self, data):
        if self.cell is not None:
            self.cell["text"] += data

    def handle_endtag(self, tag):
        if tag in {"th", "td"}:
            assert self.cell is not None
            self.cells.append(self.cell)
            self.cell = None


fixture_dir = Path(__file__).parent / "fixtures"
for case in json.loads((fixture_dir / "corpus.json").read_text(encoding="utf-8")):
    path = fixture_dir / case["file"]
    assert hashlib.sha256(path.read_bytes()).hexdigest() == case["sha256"]
    out = convert_file(path)
    if case["format"] == "pdf":
        assert re.fullmatch(r"\s*<!-- Page 1 -->\s*", out.text)
        assert len(out.images) == 1 and any("OCR" in str(w) and "empty" in str(w) for w in out.warnings)
        print(json.dumps({"engine": "OpenDocKit", "file": path.name, "disposition": "NEEDS_OCR"}))
        continue
    proof = Cells()
    proof.feed(out.text)
    assert proof.tables == 1 and proof.row + 1 == case["rows"]
    assert max(c for _, c in proof.used) + 1 == case["cols"]
    assert proof.cells == case["cells"], "preliminary result regressed"
    print(json.dumps({"engine": "OpenDocKit", "file": path.name,
                      "structure_matched": len(proof.cells), "exact_text_matched": len(proof.cells)}))
