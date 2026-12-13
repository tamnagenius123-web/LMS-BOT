// SK03.7 (memo E1): the Google Slides seam. It can create a new presentation, apply requests to it and read it back;
// it has no method that opens, edits, shares or deletes a file it did not just create. With the drive.file grant the
// presentation lives in the student's own Drive and only app-created files are reachable.

export interface SlidesPageReadback { objectId: string; elements: { objectId: string; text: string }[] }
export interface SlidesPresentationReadback { presentationId: string; pages: SlidesPageReadback[] }

export interface GoogleSlidesPort {
  /** Creates an empty presentation; returns its id and the ids of the default slides Google adds. */
  createPresentation(accessToken: string, title: string, pageSize: { widthEmu: number; heightEmu: number }):
    Promise<{ presentationId: string; defaultSlideIds: string[] }>;
  batchUpdate(accessToken: string, presentationId: string, requests: readonly Record<string, unknown>[]): Promise<void>;
  read(accessToken: string, presentationId: string): Promise<SlidesPresentationReadback>;
}
