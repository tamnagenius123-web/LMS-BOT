import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { WORKSPACE_SCOPE_URIS, type GoogleOAuthPort, type WorkspaceScope } from "../packages/contracts/src/workspace-connection.js";
import { compileDesign } from "../packages/core/src/slide-design.js";
import { SK03_PROFILE } from "../packages/core/src/slide-profile.js";
import { planSlidesExport } from "../packages/core/src/slides-export-plan.js";
import type { GoogleFetch } from "../packages/providers/src/google-http.js";
import { GoogleSlidesHttp } from "../packages/providers/src/google-slides-http.js";
import { WorkspaceConnectionRefusal, WorkspaceConnectionService } from "../packages/providers/src/workspace-connection.js";
import { exportDeckToSlides } from "../packages/providers/src/workspace-slides-export.js";
import { masterKeyFromBase64 } from "../packages/vault/src/credentials.js";
import { nodeSqlitePort } from "../packages/vault/src/node-sqlite.js";
import { ProviderCredentialVault } from "../packages/vault/src/provider-credentials.js";
import { courseDeck } from "./slide-deck-fixture.js";

const tokens = () => compileDesign(readFileSync("docs/design/sk03-design/DESIGN.md", "utf8"), SK03_PROFILE);

// A synthetic Slides API: one presentation model that applies the request kinds the plan sends.
function fakeSlides(opts: { dropTextFor?: string } = {}) {
  const calls: { method: string; url: string; requests?: number }[] = [];
  const slides: { objectId: string; elements: Map<string, string> }[] = [];
  const fetch: GoogleFetch = async (url, init) => {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ method: init.method ?? "GET", url, requests: body.requests?.length });
    const u = new URL(url);
    if (u.pathname === "/v1/presentations" && init.method === "POST") {
      slides.push({ objectId: "p", elements: new Map() });
      return Response.json({ presentationId: "pres-1", slides: [{ objectId: "p" }] });
    }
    if (u.pathname === "/v1/presentations/pres-1:batchUpdate") {
      for (const r of body.requests as Record<string, any>[]) {
        if (r.deleteObject) slides.splice(slides.findIndex(s => s.objectId === r.deleteObject.objectId), 1);
        if (r.createSlide) slides.push({ objectId: r.createSlide.objectId, elements: new Map() });
        if (r.createShape) slides.find(s => s.objectId === r.createShape.elementProperties.pageObjectId)!.elements.set(r.createShape.objectId, "");
        if (r.insertText && r.insertText.objectId !== opts.dropTextFor) {
          const page = slides.find(s => s.elements.has(r.insertText.objectId))!, now = page.elements.get(r.insertText.objectId)!;
          page.elements.set(r.insertText.objectId, now.slice(0, r.insertText.insertionIndex) + r.insertText.text + now.slice(r.insertText.insertionIndex));
        }
      }
      return Response.json({ presentationId: "pres-1", replies: [] });
    }
    if (u.pathname === "/v1/presentations/pres-1") return Response.json({ presentationId: "pres-1", slides: slides.map(s => ({ objectId: s.objectId,
      pageElements: [...s.elements].map(([objectId, text]) => ({ objectId, shape: { text: { textElements: [{ textRun: { content: text + "\n" } }] } } })) })) });
    return Response.json({ error: { status: "NOT_FOUND" } }, { status: 404 });
  };
  return { fetch, calls, slides };
}

async function workspace(scopes: WorkspaceScope[]) {
  const db = nodeSqlitePort();
  const credentials = new ProviderCredentialVault(db.sql, masterKeyFromBase64(Buffer.alloc(32, 4).toString("base64"), "test-v1"));
  const oauth: GoogleOAuthPort = { exchangeCode: async () => ({ accessToken: "synthetic-access", refreshToken: "r", expiresInSec: 3600,
    grantedScopeUris: scopes.map(s => WORKSPACE_SCOPE_URIS[s]) }), refresh: async () => { throw new Error("no"); }, revoke: async () => {} };
  const service = new WorkspaceConnectionService("app:t", "app:t", db.sql, { credentials, oauth });
  const { consent } = service.beginConnect(scopes);
  await service.completeConnect(consent.consentId, consent.state, "code");
  return { service, close: db.close };
}

test("a planned deck is created as a new presentation, read back exactly, and keeps its recorded losses", async () => {
  const deck = await courseDeck(), plan = planSlidesExport(deck, tokens()), google = fakeSlides(), w = await workspace(["drive"]);
  try {
    const receipt = await exportDeckToSlides({ workspace: w.service, slides: new GoogleSlidesHttp(google.fetch) }, plan);
    assert.deepEqual(receipt.readback, { result: "PASSED", mismatches: [] });
    assert.equal(receipt.url, "https://docs.google.com/presentation/d/pres-1/edit");
    assert.deepEqual(receipt.losses, plan.losses);
    assert.ok(receipt.losses.length > 0, "losses travel with the export");
    assert.deepEqual(google.slides.map(s => s.objectId), deck.slides.map(s => `p_${s.id}`), "the default slide is gone; only planned pages remain");
    // Draft-safe: one create, then only that presentation is written or read; nothing else is touched.
    assert.equal(google.calls.filter(c => c.method === "POST" && c.url.endsWith("/v1/presentations")).length, 1);
    assert.ok(google.calls.every(c => c.url.startsWith("https://slides.googleapis.com/v1/presentations")));
    assert.ok(google.calls.slice(1).every(c => c.url.includes("/presentations/pres-1")));
    assert.deepEqual(google.calls.filter(c => c.url.includes(":batchUpdate")).map(c => c.requests),
      plan.requests.length + 1 > 400 ? [400, plan.requests.length + 1 - 400] : [plan.requests.length + 1], "requests are sent in chunks of at most 400");
  } finally { w.close(); }
});

test("a target that loses text fails the readback, and a grant without Drive never reaches Slides", async () => {
  const deck = await courseDeck(), plan = planSlidesExport(deck, tokens());
  const lossy = fakeSlides({ dropTextFor: "e_cover_title" }), w = await workspace(["drive"]);
  try {
    const receipt = await exportDeckToSlides({ workspace: w.service, slides: new GoogleSlidesHttp(lossy.fetch) }, plan);
    assert.equal(receipt.readback.result, "FAILED");
    assert.deepEqual(receipt.readback.mismatches, ["e_cover_title text differs"]);
  } finally { w.close(); }
  const none = fakeSlides(), gmailOnly = await workspace(["gmail-read"]);
  try {
    await assert.rejects(exportDeckToSlides({ workspace: gmailOnly.service, slides: new GoogleSlidesHttp(none.fetch) }, plan),
      (e: unknown) => e instanceof WorkspaceConnectionRefusal && e.code === "scope_not_granted");
    assert.equal(none.calls.length, 0);
  } finally { gmailOnly.close(); }
  // The adapter has no share, permission, copy or delete-file surface.
  assert.deepEqual(Object.getOwnPropertyNames(GoogleSlidesHttp.prototype).sort(), ["batchUpdate", "constructor", "createPresentation", "read"]);
});
