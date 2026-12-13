import type { GoogleFetch } from "../packages/providers/src/google-http.js";

// A synthetic Slides API: one presentation model that applies the request kinds the plan sends.
export function fakeSlides(opts: { dropTextFor?: string } = {}) {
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
