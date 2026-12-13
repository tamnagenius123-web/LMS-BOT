import type { SlideTemplate } from "../slide-template.js";
import { academic } from "./academic.js";
import { boldTitle } from "./bold-title.js";
import { cardGrid } from "./card-grid.js";
import { darkKeynote } from "./dark-keynote.js";
import { dataFocus } from "./data-focus.js";
import { minimalReport } from "./minimal-report.js";
import { photoCover } from "./photo-cover.js";

// One line per template. SK03.9–SK03.13 each add exactly one line here.
export const SLIDE_TEMPLATES: Readonly<Record<string, SlideTemplate>> = {
  [minimalReport.id]: minimalReport,
  [boldTitle.id]: boldTitle,
  [dataFocus.id]: dataFocus,
  [cardGrid.id]: cardGrid,
  [darkKeynote.id]: darkKeynote,
  [photoCover.id]: photoCover,
  [academic.id]: academic,
};
