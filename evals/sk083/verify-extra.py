import json, hashlib, sys
from copy import deepcopy
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
class TableReader(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.roots = []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "table":
            node = {"rows": 0, "cols": 0, "cells": []}
            if self.stack:
                parent = self.stack[-1]["cell"]
                assert parent is not None
                parent["children"].append(node)
            else:
                self.roots.append(node)
            self.stack.append({"node": node, "used": set(), "r": -1, "cell": None})
            return
        if not self.stack:
            return
        f = self.stack[-1]
        if tag == "tr":
            f["r"] += 1
        elif tag in ("th", "td"):
            r, c = f["r"], 0
            while (r, c) in f["used"]:
                c += 1
            rs, cs = int(attrs.get("rowspan", 1)), int(attrs.get("colspan", 1))
            assert r >= 0 and rs > 0 and cs > 0
            footprint = {(y, x) for y in range(r, r + rs) for x in range(c, c + cs)}
            assert not f["used"].intersection(footprint)
            f["used"].update(footprint)
            item = dict(row=r, col=c, rowSpan=rs, colSpan=cs, text="", children=[])
            f["node"]["cells"].append(item)
            f["node"]["cols"] = max(f["node"]["cols"], c + cs)
            f["cell"] = item
        elif tag == "br":
            self.handle_data("\n")
    def handle_endtag(self, tag):
        if tag == "table":
            f = self.stack.pop()
            f["node"]["rows"] = f["r"] + 1
            assert all(y < f["node"]["rows"] for y, _x in f["used"])
        elif self.stack and tag in ("th", "td"):
            self.stack[-1]["cell"] = None
    def handle_data(self, text):
        if self.stack and (c := self.stack[-1]["cell"]) is not None:
            c["text"] += text


root = Path(__file__).parent / "fixtures"
HWP = "{http://www.hancom.co.kr/hwpml/2011/paragraph}"
def name(tag):
    return HWP + tag

def verified_section(filename, digest):
    p = root / filename
    assert hashlib.sha256(p.read_bytes()).hexdigest() == digest
    with ZipFile(p) as z:
        assert z.testzip() is None
        return ET.fromstring(z.read("Contents/section0.xml"))

nested = verified_section("nested.hwpx", "d84ed7ffca220dbc643ec2fe1ec0681ec037121086367cdaf746c596942544f0")
dual = verified_section("dual-table.hwpx", "81a9661ce3b905ad9268ac80a75f178ce8f39e31b1b545b8a2733cbd6bebfcde")

def xml_geometry(t):
    cells = []
    for c in t.findall(name("tr") + "/" + name("tc")):
        a, s = c.find(name("cellAddr")), c.find(name("cellSpan"))
        key = [int(a.get(k)) for k in ("rowAddr", "colAddr")] + [int(s.get(k)) for k in ("rowSpan", "colSpan")]
        cells.append(key + [list(map(xml_geometry, c.findall(name("subList") + "/" + name("p") + "/" + name("run") + "/" + name("tbl"))))])
    return [int(t.get("rowCnt")), int(t.get("colCnt")), cells]

outer = [3, 3, [
    [0, 0, 2, 1, []], [0, 1, 1, 2, []], [1, 1, 1, 1, []], [1, 2, 1, 1, []],
    [2, 0, 1, 1, []], [2, 1, 1, 1, [[2, 2, [[r,c,1,1,[]] for r in range(2) for c in range(2)]]]],
    [2, 2, 1, 1, []],
]]
assert xml_geometry(nested.find(".//" + name("tbl"))) == outer

expected_order = [
    "활동 확인표", [["항목", "상태"], ["준비", "완료"]],
    "여기서 첫 번째 확인을 마치고 다음 표로 이동합니다.",
    "활동 확인표", [["항목", "상태"], ["검토", "대기"]],
    "이 문장은 두 번째 표 뒤에 위치합니다.",
]
xml_order = []
for p in list(dual)[1:]:
    tbl = p.find(name("run") + "/" + name("tbl"))
    if tbl is None:
        xml_order.append(p.find(name("run") + "/" + name("t")).text)
    else:
        assert xml_geometry(tbl) == [2, 2, [[r,c,1,1,[]] for r in range(2) for c in range(2)]]
        xml_order.append([[c.find(".//"+name("t")).text for c in row.findall(name("tc"))] for row in tbl.findall(name("tr"))])
assert xml_order == expected_order

def geometry(t):
    return [t["rows"], t["cols"], [[c[k] for k in ("row", "col", "rowSpan", "colSpan")] +
            [list(map(geometry, c["children"]))] for c in t["cells"]]]

assert len(sys.argv) == 4, "give kordoc.json, rhwp.json, opendockit.json"
for engine, path in zip(("kordoc", "rhwp", "OpenDocKit"), sys.argv[1:]):
    sample = json.loads(Path(path).read_text())
    s = TableReader()
    s.feed(sample["nestedHtml"])
    assert not s.stack and len(s.roots) == 1
    parsed = geometry(s.roots[0])
    assert parsed == outer and sample["order"] == expected_order
    if engine == "kordoc":
        assert isinstance(sample["nestedRaw"][2][1], str)
        assert "가상 항목" in sample["nestedRaw"][2][1]
    print(f"{engine}: 11/11 nested geometry + parent, 6/6 reading order and 8/8 dual cells")
flat = deepcopy(outer)
flat[2][5][4] = []
moved = deepcopy(outer)
moved[2][6][4], moved[2][5][4] = moved[2][5][4], []
swapped = expected_order[:]
swapped[1], swapped[4] = swapped[4], swapped[1]
assert flat != outer and moved != outer and swapped != expected_order
print("3 negative controls distinguish flattening, parent relocation, and swapped same-heading tables")
