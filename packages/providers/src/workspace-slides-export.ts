// SK03.7 (memo E1): export a planned deck to Google Slides and read it back. A new presentation is created in the
// student's own Drive (drive.file); only that presentation is ever written. The receipt keeps the plan's recorded
// losses and a target readback: every planned page in order and every planned text element with its exact text.
import type { GoogleSlidesPort, SlidesPresentationReadback } from "../../contracts/src/workspace-slides.js";
import type { SlidesExportPlan, SlidesLoss } from "../../core/src/slides-export-plan.js";
import type { WorkspaceConnectionService } from "./workspace-connection.js";

export interface SlidesExportReceipt {
  presentationId: string;
  /** Opens the exported deck in Google Slides (the student's own copy). */
  url: string;
  losses: readonly SlidesLoss[];
  readback: { result: "PASSED" | "FAILED"; mismatches: string[] };
}

/** The text each planned object should hold, replayed from the plan's insertText requests. */
export function plannedTexts(plan: SlidesExportPlan): Map<string, string> {
  const texts = new Map<string, string>();
  for (const r of plan.requests) {
    const insert = (r as { insertText?: { objectId: string; insertionIndex: number; text: string } }).insertText;
    if (!insert) continue;
    const now = texts.get(insert.objectId) ?? "";
    texts.set(insert.objectId, now.slice(0, insert.insertionIndex) + insert.text + now.slice(insert.insertionIndex));
  }
  return texts;
}

export function compareReadback(plan: SlidesExportPlan, readback: SlidesPresentationReadback): string[] {
  const mismatches: string[] = [];
  const pages = plan.requests.flatMap(r => { const c = (r as { createSlide?: { objectId: string } }).createSlide; return c ? [c.objectId] : []; });
  const read = readback.pages.map(p => p.objectId);
  if (JSON.stringify(read) !== JSON.stringify(pages)) mismatches.push(`pages ${read.join(",")} ≠ planned ${pages.join(",")}`);
  const elements = new Map(readback.pages.flatMap(p => p.elements.map(e => [e.objectId, e.text] as const)));
  for (const [objectId, text] of plannedTexts(plan)) {
    if (!elements.has(objectId)) mismatches.push(`${objectId} is missing`);
    else if (elements.get(objectId) !== text) mismatches.push(`${objectId} text differs`);
  }
  return mismatches;
}

/** U102: `creating` is called just before the create request leaves, and `created` as soon as Google names the new
 *  presentation and before any content is written, so a caller can record which presentation an attempt made. */
export interface SlidesExportProgress { creating?(): void; created?(presentationId: string): void }
export async function exportDeckToSlides(deps: { workspace: WorkspaceConnectionService; slides: GoogleSlidesPort },
  plan: SlidesExportPlan, progress: SlidesExportProgress = {}): Promise<SlidesExportReceipt> {
  const { accessToken } = await deps.workspace.leaseAccessToken("drive");
  progress.creating?.();
  const created = await deps.slides.createPresentation(accessToken, plan.title, plan.pageSize);
  progress.created?.(created.presentationId);
  // Google adds a default title slide to a new presentation; it is removed so only planned pages remain.
  await deps.slides.batchUpdate(accessToken, created.presentationId,
    [...created.defaultSlideIds.map(objectId => ({ deleteObject: { objectId } })), ...plan.requests]);
  const mismatches = compareReadback(plan, await deps.slides.read(accessToken, created.presentationId));
  return { presentationId: created.presentationId, url: `https://docs.google.com/presentation/d/${created.presentationId}/edit`,
    losses: plan.losses, readback: { result: mismatches.length ? "FAILED" : "PASSED", mismatches } };
}
