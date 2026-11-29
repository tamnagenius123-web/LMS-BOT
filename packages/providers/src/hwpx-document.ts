import { createHash } from "node:crypto";
import { extractFormSchema, fillHwpx, inferFieldType, isLabelCell, markdownToHwpx, parse, validateHwpx, type IRBlock } from "kordoc";
import type { DocumentParseInput } from "../../contracts/src/document-parse.js";
import type { HwpxDraft, HwpxFormField, HwpxTemplateIntake } from "../../contracts/src/hwpx-document.js";
import { ModelFault, ROUTES, type ModelPort, type ModelResult } from "../../contracts/src/model.js";
import type { ObjectStorePort } from "../../vault/src/object-store.js";
import { KORDOC_VERSION } from "./document-parse.js";

// Unit SK14, HWPX document generation (contract: contracts/hwpx-document.ts).
// Engine: kordoc (MIT), the same engine and byte check as SK08.2. Written
// independently; no hwpx-docs (AGPL-3.0) code or structure is used.
//
// Template intake parses the stored form after checking its bytes against
// the source revision, and detects fields only from the parsed tables.
// Drafted values come from the model through the BK01 route and may only
// name detected fields. Filling and generation write a new object; the
// original form is never written. Every output is validated as an HWPX
// container before it is stored, and it is a draft, never a submission.

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ENGINE = { id: "kordoc", version: KORDOC_VERSION } as const;

function blankLabelCells(blocks: readonly IRBlock[]): string[] {
  const labels: string[] = [];
  for (const b of blocks) for (const row of b.table?.cells ?? [])
    for (let c = 0; c + 1 < row.length; c++) {
      const label = row[c]!.text.trim();
      if (label && !row[c + 1]!.text.trim() && isLabelCell(label)) labels.push(label);
    }
  return labels;
}

export class HwpxDocumentService {
  constructor(private readonly objects: ObjectStorePort) {}

  private async templateBytes(input: DocumentParseInput): Promise<Uint8Array> {
    if (input.fileType !== "hwpx") throw new Error("form filling needs an HWPX template");
    const stored = await this.objects.get(input.objectKey);
    if (!stored) throw new Error("the template's bytes are not stored");
    if (stored.body.length !== input.byteSize || sha256(stored.body) !== input.sha256)
      throw new Error("stored bytes differ from the source revision");
    return stored.body;
  }

  async intakeTemplate(input: DocumentParseInput): Promise<HwpxTemplateIntake> {
    const r = await parse(new Uint8Array(await this.templateBytes(input)).buffer);
    if (!r.success) throw new Error(`kordoc could not parse the template: ${r.error}`);
    if (r.fileType !== "hwpx") throw new Error(`detected ${r.fileType}, but an HWPX template was expected`);
    const schema = extractFormSchema(r.blocks);
    const fields: HwpxFormField[] = schema.fields.map(f => ({ label: f.label.trim(), type: f.type, required: !!f.required, empty: f.empty, detectedBy: "kordoc-schema" }));
    for (const label of blankLabelCells(r.blocks))
      if (!fields.some(f => f.label === label))
        fields.push({ label, type: inferFieldType(label, ""), required: /[※*★]|\(필수\)/.test(label), empty: true, detectedBy: "blank-label-cell" });
    return { template: input.source, fields, confidence: schema.confidence };
  }

  async draftValues(intake: HwpxTemplateIntake, brief: string, opts: { model: ModelPort; runId: string }):
    Promise<{ values: Record<string, string>; receipt: ModelResult["receipt"] }> {
    const labels = new Set(intake.fields.map(f => f.label));
    const result = await opts.model.generate({
      tenantId: intake.template.tenantId, requestId: `${opts.runId}/form-draft`, task: "form-draft", effort: ROUTES["form-draft"],
      instructions: "Fill the form fields from the user's brief. Answer with one JSON object mapping a field label to its value, using only the labels given; leave out any field the brief does not give a value for. Do not invent personal details.",
      input: JSON.stringify({ brief, fields: intake.fields.map(f => ({ label: f.label, type: f.type })) }), maxOutputTokens: 1500,
    });
    let answer: unknown;
    try { answer = JSON.parse(result.text); } catch { answer = null; }
    if (!answer || typeof answer !== "object" || Array.isArray(answer)) throw new ModelFault("invalid_output", "expected a JSON object of field values");
    const values: Record<string, string> = {};
    for (const [label, value] of Object.entries(answer)) {
      if (!labels.has(label)) throw new ModelFault("invalid_output", "a drafted value names a field the form does not have");
      if (typeof value !== "string") throw new ModelFault("invalid_output", "a drafted value is not text");
      if (value.trim()) values[label] = value.trim();
    }
    return { values, receipt: result.receipt };
  }

  async fillForm(input: DocumentParseInput, values: Readonly<Record<string, string>>): Promise<HwpxDraft> {
    const filled = await fillHwpx(new Uint8Array(await this.templateBytes(input)).buffer, { ...values });
    return this.store(input.source.tenantId, "form-fill", input.source, new Uint8Array(filled.buffer),
      filled.filled.map(f => f.label), filled.unmatched);
  }

  async generateFromMarkdown(tenantId: string, markdown: string): Promise<HwpxDraft> {
    return this.store(tenantId, "generated", null, new Uint8Array(await markdownToHwpx(markdown)), [], []);
  }

  private async store(tenantId: string, kind: HwpxDraft["kind"], template: HwpxDraft["template"], body: Uint8Array,
    filled: readonly string[], unmatched: readonly string[]): Promise<HwpxDraft> {
    const check = await validateHwpx(body);
    if (!check.ok) throw new Error(`the produced HWPX is not a valid container (${check.issues.length} issues)`);
    const digest = sha256(body);
    const objectKey = `drafts/hwpx/${tenantId}/${digest}.hwpx`;
    // Content-addressed and write-once: an existing object under this key has these exact bytes.
    if (!(await this.objects.putIfMatch(objectKey, body, null)) && !(await this.objects.get(objectKey)))
      throw new Error("could not store the draft");
    return { tenantId, kind, template, objectKey, sha256: digest, byteSize: body.length, filled: [...new Set(filled)],
      unmatched: [...unmatched], validation: { ok: true, issues: check.issues.length }, engine: ENGINE, state: "draft" };
  }
}
