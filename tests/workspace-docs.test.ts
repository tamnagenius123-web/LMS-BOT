import assert from "node:assert/strict";
import test from "node:test";
import type { Citation } from "../packages/core/src/citations.js";
import type {
  AssignmentDocRequest, DocsCopyMetadata, DocsParagraph, DocsRequest, GoogleDocsPort,
} from "../packages/contracts/src/workspace-docs.js";
import { DocsRefusal, WorkspaceDocsService } from "../packages/providers/src/workspace-docs.js";

// SK09 — Google Docs assignment drafts from a template Doc. The fake Docs/Drive below is the only
// Google surface; no real account, file or token exists here.
const TEMPLATE = ["{{title}}", "{{author}} · {{course}} · {{date}}", "Contents", "{{toc}}", "{{body}}", "References", "{{references}}", "{{citation_note}}"];

class FakeDocs implements GoogleDocsPort {
  readonly docs = new Map<string, { paragraphs: { text: string; style: string }[]; meta?: DocsCopyMetadata }>();
  readonly calls: string[] = [];
  constructor(template = TEMPLATE) { this.docs.set("template-1", { paragraphs: template.map(text => ({ text, style: "NORMAL_TEXT" })) }); }
  async findByDocKey(_t: string, folderId: string, docKey: string) {
    this.calls.push("find");
    for (const [id, d] of this.docs) if (d.meta?.parents[0] === folderId && d.meta.appProperties.lmsBotDocKey === docKey) return { id };
    return null;
  }
  async copyTemplate(_t: string, templateId: string, meta: DocsCopyMetadata) {
    const id = `doc-${this.docs.size}`;
    this.calls.push(`copy:${templateId}:${meta.parents[0]}`);
    this.docs.set(id, { paragraphs: this.docs.get(templateId)!.paragraphs.map(p => ({ ...p })), meta });
    return { id };
  }
  async read(_t: string, documentId: string) {
    this.calls.push(`read:${documentId}`);
    let index = 1;
    const paragraphs: DocsParagraph[] = this.docs.get(documentId)!.paragraphs.map(p => {
      const startIndex = index; index += p.text.length + 1;
      return { startIndex, endIndex: index, text: p.text, namedStyleType: p.style };
    });
    return { paragraphs };
  }
  async batchUpdate(_t: string, documentId: string, requests: readonly DocsRequest[]) {
    this.calls.push(`update:${documentId}:${requests.length}`);
    const doc = this.docs.get(documentId)!;
    for (const r of requests) {
      if ("replaceAllText" in r) {
        const { containsText: { text }, replaceText } = r.replaceAllText;
        doc.paragraphs = doc.paragraphs.flatMap(p => p.text.includes(text)
          ? p.text.split(text).join(replaceText).split("\n").map(t => ({ text: t, style: p.style })) : [p]);
      } else {
        const { range, paragraphStyle } = r.updateParagraphStyle;
        const read = await this.read(_t, documentId);
        read.paragraphs.forEach((p, i) => { if (p.startIndex === range.startIndex && p.endIndex === range.endIndex) doc.paragraphs[i]!.style = paragraphStyle.namedStyleType; });
      }
    }
    return {};
  }
}
const lease = { leaseAccessToken: async (scope: string) => { assert.equal(scope, "drive"); return { accessToken: "synthetic-access" }; } };
const refs: Citation[] = [
  { style: "apa", text: "Knuth, D. (1968). The art of computer programming.", gaps: [] },
  { style: "apa", text: "[author missing] (2020). Graph search notes.", gaps: ["authors"] },
];
const request = (over: Partial<AssignmentDocRequest> = {}): AssignmentDocRequest => ({
  tenantId: "tenant-a", templateFileId: "template-1", folderId: "folder-1", fileName: "자료구조 과제 1",
  cover: { title: "그래프 탐색 보고서", author: "김학생", course: "자료구조", date: "2026-11-30" },
  sections: [
    { heading: "서론", level: 1, paragraphs: ["그래프는 관계를 표현한다 [1]."] },
    { heading: "방법", level: 2, paragraphs: ["BFS를 사용했다 [2].", "간선을 센다."] },
  ],
  references: refs, ...over,
});
const texts = (d: FakeDocs, id: string) => d.docs.get(id)!.paragraphs.map(p => [p.text, p.style]);

test("a template copy in the chosen folder gets cover, generated heading list, styled body, references and citation note", async () => {
  const docs = new FakeDocs();
  const service = new WorkspaceDocsService({ workspace: lease, docs });
  const draft = await service.createAssignmentDoc(request());
  assert.equal(draft.state, "draft");
  assert.equal(draft.headingsStyled, 2);
  assert.deepEqual([draft.references, draft.referenceGaps], [2, 1]);
  assert.deepEqual(docs.docs.get(draft.documentId)!.meta, { name: "자료구조 과제 1", parents: ["folder-1"], appProperties: { lmsBotDocKey: draft.docKey } });
  assert.deepEqual(texts(docs, draft.documentId), [
    ["그래프 탐색 보고서", "NORMAL_TEXT"], ["김학생 · 자료구조 · 2026-11-30", "NORMAL_TEXT"], ["Contents", "NORMAL_TEXT"],
    ["1. 서론", "NORMAL_TEXT"], ["  1.1. 방법", "NORMAL_TEXT"],
    ["서론", "HEADING_1"], ["그래프는 관계를 표현한다 [1].", "NORMAL_TEXT"], ["방법", "HEADING_2"], ["BFS를 사용했다 [2].", "NORMAL_TEXT"], ["간선을 센다.", "NORMAL_TEXT"],
    ["References", "NORMAL_TEXT"],
    ["[1] Knuth, D. (1968). The art of computer programming.", "NORMAL_TEXT"], ["[2] [author missing] (2020). Graph search notes.", "NORMAL_TEXT"],
    ["Citation style: APA. 2 references; 1 with marked metadata gaps.", "NORMAL_TEXT"]]);
  assert.equal(docs.calls.filter(c => c.startsWith("copy")).length, 1);
});

test("a replay finds the existing copy by its key instead of copying the template again", async () => {
  const docs = new FakeDocs();
  const service = new WorkspaceDocsService({ workspace: lease, docs });
  const first = await service.createAssignmentDoc(request());
  const again = await service.createAssignmentDoc(request());
  assert.equal(again.documentId, first.documentId);
  assert.equal(docs.calls.filter(c => c.startsWith("copy")).length, 1);
  assert.equal(again.headingsStyled, 2);
});

test("a citation marker with no retrieved reference, or a template without required placeholders, is refused before any copy", async () => {
  const docs = new FakeDocs();
  const service = new WorkspaceDocsService({ workspace: lease, docs });
  await assert.rejects(service.createAssignmentDoc(request({ sections: [{ heading: "서론", level: 1, paragraphs: ["근거 없는 주장 [3]."] }] })),
    (e: unknown) => e instanceof DocsRefusal && e.code === "unresolved_citation");
  const bare = new FakeDocs(["{{title}}", "{{body}}"]);
  await assert.rejects(new WorkspaceDocsService({ workspace: lease, docs: bare }).createAssignmentDoc(request()),
    (e: unknown) => e instanceof DocsRefusal && e.code === "template_missing_placeholder");
  assert.deepEqual([...docs.calls, ...bare.calls].filter(c => c.startsWith("copy")), []);
});
