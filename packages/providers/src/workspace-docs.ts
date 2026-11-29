import { createHash } from "node:crypto";
import {
  OPTIONAL_PLACEHOLDERS, REQUIRED_PLACEHOLDERS, type AssignmentDocDraft, type AssignmentDocRequest,
  type DocsRequest, type GoogleDocsPort,
} from "../../contracts/src/workspace-docs.js";

// Unit SK09, Google Docs assignment documents (contract: contracts/workspace-docs.ts).
// Flow: lease the GW01 drive token, read the selected template and refuse it
// unless it has the required placeholders, find the copy by its key or copy
// the template into the chosen folder, fill every known placeholder with
// replaceAllText, then style the section headings from a readback. Every
// step is safe to repeat: the copy is found by key, a filled placeholder no
// longer matches, and re-applying a heading style is a no-op.
//
// Closed citations: a body marker [n] must name one of the given SK02
// references; a claim citing nothing that was retrieved is refused.

export class DocsRefusal extends Error {
  constructor(readonly code: "invalid_request" | "unresolved_citation" | "template_missing_placeholder", message: string) { super(message); }
}
export interface WorkspaceDocsDeps {
  workspace: { leaseAccessToken(scope: "drive"): Promise<{ accessToken: string }> };
  docs: GoogleDocsPort;
}
const tag = (name: string) => `{{${name}}}`;

function validate(req: AssignmentDocRequest): void {
  const bad = (m: string) => new DocsRefusal("invalid_request", m);
  if (!req.templateFileId || !req.folderId || !req.fileName.trim() || !req.cover.title.trim()) throw bad("template, folder, file name and title are required");
  if (!req.sections.length || req.sections.some(s => !s.heading.trim() || ![1, 2, 3].includes(s.level))) throw bad("every section needs a heading and a level 1-3");
  const content = [...Object.values(req.cover), ...req.sections.flatMap(s => [s.heading, ...s.paragraphs]), ...req.references.map(r => r.text)];
  if (content.some(t => t.includes("{{"))) throw bad("content may not contain placeholder braces");
  for (const s of req.sections) for (const p of s.paragraphs) for (const m of p.matchAll(/\[(\d+)\]/g)) {
    const n = Number(m[1]);
    if (n < 1 || n > req.references.length) throw new DocsRefusal("unresolved_citation", `marker [${n}] names no retrieved reference`);
  }
}

function contents(sections: AssignmentDocRequest["sections"]): string {
  const counters = [0, 0, 0];
  return sections.map(s => {
    counters[s.level - 1]!++;
    for (let i = s.level; i < 3; i++) counters[i] = 0;
    return `${"  ".repeat(s.level - 1)}${counters.slice(0, s.level).join(".")}. ${s.heading}`;
  }).join("\n");
}

export class WorkspaceDocsService {
  constructor(private readonly deps: WorkspaceDocsDeps) {}

  async createAssignmentDoc(req: AssignmentDocRequest): Promise<AssignmentDocDraft> {
    validate(req);
    const { accessToken } = await this.deps.workspace.leaseAccessToken("drive");
    const { docs } = this.deps;
    const template = (await docs.read(accessToken, req.templateFileId)).paragraphs.map(p => p.text).join("\n");
    for (const name of REQUIRED_PLACEHOLDERS)
      if (!template.includes(tag(name))) throw new DocsRefusal("template_missing_placeholder", `the template has no ${tag(name)} placeholder`);
    const docKey = createHash("sha256").update(JSON.stringify([req.tenantId, req.templateFileId, req.folderId, req.fileName,
      req.cover, req.sections, req.references.map(r => r.text)])).digest("hex");
    const existing = await docs.findByDocKey(accessToken, req.folderId, docKey);
    const documentId = existing?.id
      ?? (await docs.copyTemplate(accessToken, req.templateFileId, { name: req.fileName, parents: [req.folderId], appProperties: { lmsBotDocKey: docKey } })).id;

    const gaps = req.references.filter(r => r.gaps.length).length;
    const style = req.references[0]?.style.toUpperCase() ?? "none";
    const values: Record<(typeof REQUIRED_PLACEHOLDERS)[number] | (typeof OPTIONAL_PLACEHOLDERS)[number], string> = {
      title: req.cover.title, author: req.cover.author, course: req.cover.course, date: req.cover.date,
      toc: contents(req.sections),
      citation_note: `Citation style: ${style}. ${req.references.length} references; ${gaps} with marked metadata gaps.`,
      references: req.references.map((r, i) => `[${i + 1}] ${r.text}`).join("\n"),
      body: req.sections.map(s => [s.heading, ...s.paragraphs].join("\n")).join("\n"),
    };
    await docs.batchUpdate(accessToken, documentId, Object.entries(values).map(([name, replaceText]): DocsRequest =>
      ({ replaceAllText: { containsText: { text: tag(name), matchCase: true }, replaceText } })));

    const { paragraphs } = await docs.read(accessToken, documentId);
    const styles: DocsRequest[] = [];
    let next = 0;
    for (const p of paragraphs) {
      const s = req.sections[next];
      if (s && p.text.trim() === s.heading.trim()) {
        styles.push({ updateParagraphStyle: { range: { startIndex: p.startIndex, endIndex: p.endIndex },
          paragraphStyle: { namedStyleType: `HEADING_${s.level}` }, fields: "namedStyleType" } });
        next++;
      }
    }
    if (styles.length) await docs.batchUpdate(accessToken, documentId, styles);
    const unfilled = [...new Set(paragraphs.flatMap(p => [...p.text.matchAll(/\{\{[^{}]*\}\}/g)].map(m => m[0])))];
    return { documentId, docKey, templateFileId: req.templateFileId, folderId: req.folderId, headingsStyled: styles.length,
      references: req.references.length, referenceGaps: gaps, unfilledPlaceholders: unfilled, state: "draft" };
  }
}
