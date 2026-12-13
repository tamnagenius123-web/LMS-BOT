// SK03.7: the HTTP GoogleSlidesPort over the Slides API v1 (create, batchUpdate, get). The access token is the GW01
// lease (drive.file). Requests are sent in chunks Google accepts; a malformed answer fails closed.
import type { GoogleSlidesPort, SlidesPageReadback } from "../../contracts/src/workspace-slides.js";
import { bearer, GoogleApiError, googleCall, isObject, type GoogleFetch } from "./google-http.js";

const SLIDES = "https://slides.googleapis.com/v1/presentations";
const CHUNK = 400;
const post = (accessToken: string, body: unknown): RequestInit =>
  ({ method: "POST", headers: { ...bearer(accessToken), "content-type": "application/json" }, body: JSON.stringify(body) });
const ID = /^[A-Za-z0-9_-]{1,200}$/;

export class GoogleSlidesHttp implements GoogleSlidesPort {
  constructor(private readonly fetch: GoogleFetch) {}

  async createPresentation(accessToken: string, title: string, pageSize: { widthEmu: number; heightEmu: number }) {
    const body = await googleCall(this.fetch, SLIDES, post(accessToken, { title, pageSize: {
      width: { magnitude: pageSize.widthEmu, unit: "EMU" }, height: { magnitude: pageSize.heightEmu, unit: "EMU" } } }));
    if (!isObject(body) || typeof body.presentationId !== "string" || !ID.test(body.presentationId))
      throw new GoogleApiError(502, "malformed_presentation");
    const slides = Array.isArray(body.slides) ? body.slides : [];
    return { presentationId: body.presentationId,
      defaultSlideIds: slides.flatMap(s => isObject(s) && typeof s.objectId === "string" ? [s.objectId] : []) };
  }

  async batchUpdate(accessToken: string, presentationId: string, requests: readonly Record<string, unknown>[]) {
    if (!ID.test(presentationId)) throw new GoogleApiError(400, "invalid_presentation_id");
    for (let i = 0; i < requests.length; i += CHUNK)
      await googleCall(this.fetch, `${SLIDES}/${presentationId}:batchUpdate`, post(accessToken, { requests: requests.slice(i, i + CHUNK) }));
  }

  async read(accessToken: string, presentationId: string) {
    if (!ID.test(presentationId)) throw new GoogleApiError(400, "invalid_presentation_id");
    const fields = "presentationId,slides(objectId,pageElements(objectId,shape(text(textElements(textRun(content))))))";
    const body = await googleCall(this.fetch, `${SLIDES}/${presentationId}?fields=${encodeURIComponent(fields)}`,
      { method: "GET", headers: bearer(accessToken) });
    if (!isObject(body) || body.presentationId !== presentationId) throw new GoogleApiError(502, "malformed_presentation");
    const pages: SlidesPageReadback[] = (Array.isArray(body.slides) ? body.slides : []).filter(isObject).map(slide => ({
      objectId: String(slide.objectId),
      elements: (Array.isArray(slide.pageElements) ? slide.pageElements : []).filter(isObject).map(el => {
        const text = isObject(el.shape) && isObject(el.shape.text) && Array.isArray(el.shape.text.textElements)
          ? el.shape.text.textElements.map(te => isObject(te) && isObject(te.textRun) && typeof te.textRun.content === "string" ? te.textRun.content : "").join("")
          : "";
        // Slides ends every text body with a newline; the plan's text does not.
        return { objectId: String(el.objectId), text: text.replace(/\n$/, "") };
      }),
    }));
    return { presentationId, pages };
  }
}
