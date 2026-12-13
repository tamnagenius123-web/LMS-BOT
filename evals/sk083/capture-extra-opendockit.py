"""Convert two synthetic fixtures without outbound calls or child processes."""
import json
from pathlib import Path
import sys
def audit(event, _args):
    if event in {"socket.connect", "socket.getaddrinfo", "socket.gethostbyname",
                 "subprocess.Popen", "os.posix_spawn", "os.system"}:
        raise RuntimeError("offline evaluation forbids " + event)
sys.addaudithook(audit)
from opendockit import convert_file
base = Path(__file__).parent / "fixtures"
nested = convert_file(base / "nested.hwpx")
dual = convert_file(base / "dual-table.hwpx")
assert not nested.warnings and not dual.warnings
order = []
for block in dual.text.strip("\n").split("\n\n"):
    if not block.startswith("| "):
        order.append(block)
        continue
    rows = block.splitlines()
    assert rows[1] == "| --- | --- |"
    order.append([r.removeprefix("| ").removesuffix(" |").split(" | ")
                  for r in [rows[0], *rows[2:]]])
print(json.dumps({"nestedHtml": nested.text, "order": order}, ensure_ascii=False))
