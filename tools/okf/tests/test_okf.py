import json
import shutil
import tempfile
import unittest
from pathlib import Path

import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from build_graph import build, impact, snapshot
from validate import validate_bundle

def put(root, path, text):
    p=root/path; p.parent.mkdir(parents=True,exist_ok=True); p.write_text(text,encoding="utf-8")

def index(root):
    put(root,"index.md",'---\nokf_version: "0.3"\n---\n# Bundle\n')

def doc(ident, body="Body", relations=None, status="active", title="Doc"):
    rels=json.dumps(relations or [])
    return f"""---
type: Design
title: {title}
description: Synthetic fixture
tags: [test]
sources: []
x-lms-profile: "1"
x-lms-id: {ident}
x-lms-status: {status}
x-lms-relations: {rels}
---
# Heading

{body}
"""

class OKFTests(unittest.TestCase):
    def setUp(self):
        self.tmp=Path(tempfile.mkdtemp())
        self.base=self.tmp/"base"; self.head=self.tmp/"head"
        self.base.mkdir(); self.head.mkdir(); index(self.base); index(self.head)
    def tearDown(self): shutil.rmtree(self.tmp)
    def test_rename_preserves_id(self):
        put(self.base,"old.md",doc("lms.design.alpha"))
        put(self.head,"new.md",doc("lms.design.alpha"))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertTrue(any(c["cause"] in {"moved","renamed"} for c in report["changes"]))
    def test_deleted_dependency_is_impacted(self):
        put(self.base,"source.md",doc("lms.design.source"))
        put(self.base,"consumer.md",doc("lms.design.consumer",relations=[{"kind":"depends_on","target":"lms.design.source"}]))
        put(self.head,"consumer.md",doc("lms.design.consumer",relations=[{"kind":"depends_on","target":"lms.design.source"}]))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertTrue(any(x["impact_id"]=="lms.design.consumer" for x in report["impacts"]))
    def test_edge_removal_detected(self):
        put(self.base,"a.md",doc("lms.design.a",relations=[{"kind":"validates","target":"lms.design.b"}]))
        put(self.base,"b.md",doc("lms.design.b"))
        put(self.head,"a.md",doc("lms.design.a")); put(self.head,"b.md",doc("lms.design.b"))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertTrue(any(c["cause"]=="edge_removed" for c in report["changes"]))
    def test_metadata_only_change_has_downstream_impact(self):
        put(self.base,"a.md",doc("lms.a",status="draft")); put(self.head,"a.md",doc("lms.a",status="active"))
        dep=[{"kind":"depends_on","target":"lms.a"}]
        put(self.base,"b.md",doc("lms.b",relations=dep)); put(self.head,"b.md",doc("lms.b",relations=dep))
        report=impact(snapshot(self.base),snapshot(self.head))
        meta=[c for c in report["changes"] if c["cause"]=="metadata_changed"]
        self.assertEqual([(c["id"],c["fields"]) for c in meta],
            [("lms.a",{"x-lms-status":{"old":"draft","new":"active"}})])
        self.assertIn("lms.b",{r["impact_id"] for r in report["impacts"] if r["cause"]["cause"]=="metadata_changed"})
    def test_unknown_extension_key_is_semantic_but_identity_and_relations_are_not(self):
        base_doc=doc("lms.a"); head_doc=doc("lms.a").replace("x-lms-profile: \"1\"\n","x-lms-profile: \"1\"\nx-review-owner: lane-b\n")
        put(self.base,"a.md",base_doc); put(self.head,"a.md",head_doc)
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertEqual([(c["cause"],sorted(c.get("fields",{}))) for c in report["changes"]],[("metadata_changed",["x-review-owner"])])
        put(self.head,"a.md",doc("lms.a",relations=[{"kind":"cites","target":"lms.a"}]))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertNotIn("metadata_changed",[c["cause"] for c in report["changes"]])
    def test_unchanged_metadata_is_not_a_cause(self):
        put(self.base,"a.md",doc("lms.a")); put(self.head,"a.md",doc("lms.a",body="Edited"))
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertEqual([c["cause"] for c in report["changes"]],["body_changed"])
    def test_duplicate_id_rejected(self):
        put(self.base,"a.md",doc("lms.design.same")); put(self.base,"b.md",doc("lms.design.same"))
        errors,_=validate_bundle(self.base)
        self.assertTrue(any(e["code"]=="LMS009" for e in errors))
    def test_supersedes_cycle_rejected(self):
        put(self.base,"a.md",doc("lms.design.a",relations=[{"kind":"supersedes","target":"lms.design.b"}],status="active"))
        put(self.base,"b.md",doc("lms.design.b",relations=[{"kind":"supersedes","target":"lms.design.a"}],status="superseded"))
        errors,_=validate_bundle(self.base)
        self.assertTrue(any(e["code"]=="LMS013" for e in errors))
    def test_d8_classifies_named_paths_but_not_unknown_directories(self):
        for path in ("astra-round4-original/upstream.md", "astra-sk03-original/upstream.md", "ui/studio.md"):
            put(self.head, path, "# Inventory fixture\n")
        out = self.tmp / "out"
        build(self.head, out, self.base, self.head)
        report = json.loads((out / "impact.json").read_text())
        coverage = json.loads((out / "coverage.json").read_text())
        self.assertEqual(report["analysis_status"], "complete")
        self.assertEqual(coverage["inventory_only"], ["ui/studio.md"])
        put(self.head, "astra-future-original/unknown.md", "# Unknown fixture\n")
        report = impact(snapshot(self.base), snapshot(self.head))
        self.assertEqual(report["analysis_status"], "incomplete")
        self.assertEqual(report["unmigrated"]["head"], ["astra-future-original/unknown.md"])

    def test_unmigrated_marks_incomplete(self):
        put(self.base,"legacy.md","# no metadata\n"); put(self.head,"legacy.md","# no metadata\n")
        report=impact(snapshot(self.base),snapshot(self.head))
        self.assertEqual(report["analysis_status"],"incomplete")
    def test_identical_build_outputs(self):
        put(self.base,"a.md",doc("lms.design.a"))
        out1=self.tmp/"out1"; out2=self.tmp/"out2"
        build(self.base,out1); build(self.base,out2)
        names=["graph.json","index.md","coverage.json","impact.json","impact-summary.md"]
        self.assertEqual({n:(out1/n).read_bytes() for n in names},
                         {n:(out2/n).read_bytes() for n in names})

    def test_shipped_fixtures_validate_and_compare_clean(self):
        fixtures=Path(__file__).resolve().parent/"fixtures"
        for root in (fixtures/"base", fixtures/"head"):
            errors,_=validate_bundle(root)
            self.assertEqual([e for e in errors if e["severity"]=="error"],[])
        report=impact(snapshot(fixtures/"base"),snapshot(fixtures/"head"))
        self.assertEqual(report["changes"],[])
        self.assertEqual(report["impacts"],[])
        self.assertEqual(report["analysis_status"],"complete")

if __name__=="__main__": unittest.main()
