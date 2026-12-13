import type { SlideSpec, SlideTheme } from "./slide-html.js";

// Slide export (SK03.2). Google Slides is the sharing target and PPTX
// is the file adapter. Motion is a static frame on both. No live call.

const CANVAS_PX = { width: 1280, height: 720 };
const MARGIN_PX = { left: 64, top: 56 };
const TITLE_PT = 33;
const BODY_PT = 15;

export interface StaticSlideFrame {
  id: string;
  title: string;
  body: string;
  motion: "static-frame";
}

export interface PptxSlide {
  id: string;
  title: string;
  body: string;
  xIn: number;
  yIn: number;
  widthIn: number;
  heightIn: number;
  titlePt: number;
  bodyPt: number;
  backgroundHex: string;
  motion: "static-frame";
}

export interface GoogleSlidesPage {
  objectId: string;
  title: string;
  body: string;
  motion: "static-frame";
}

export interface SlideExport {
  frames: readonly StaticSlideFrame[];
  pptx: readonly PptxSlide[];
  googleSlides: { sharingTarget: true; pages: readonly GoogleSlidesPage[] };
}

const pxToIn = (px: number): number => px / 96;

export function exportSlides(slides: readonly SlideSpec[], theme: SlideTheme): SlideExport {
  if (!slides.length) throw new Error("a deck needs a slide");
  if (new Set(slides.map(slide => slide.id)).size !== slides.length) throw new Error("slide ids must be unique");
  const background = theme.colors.bg;
  if (!background?.value.startsWith("#") || background.value.length !== 7) throw new Error("slide theme is missing a background");
  const backgroundHex = background.value.slice(1);
  const frames: StaticSlideFrame[] = [];
  const pptx: PptxSlide[] = [];
  const pages: GoogleSlidesPage[] = [];
  for (const slide of slides) {
    if (!/^[A-Za-z0-9_-]+$/.test(slide.id)) throw new Error("slide id must be an object id");
    frames.push({ id: slide.id, title: slide.title, body: slide.body, motion: "static-frame" });
    pptx.push({
      id: slide.id,
      title: slide.title,
      body: slide.body,
      xIn: pxToIn(MARGIN_PX.left),
      yIn: pxToIn(MARGIN_PX.top),
      widthIn: pxToIn(CANVAS_PX.width),
      heightIn: pxToIn(CANVAS_PX.height),
      titlePt: TITLE_PT,
      bodyPt: BODY_PT,
      backgroundHex,
      motion: "static-frame",
    });
    pages.push({ objectId: slide.id, title: slide.title, body: slide.body, motion: "static-frame" });
  }
  return { frames, pptx, googleSlides: { sharingTarget: true, pages } };
}
