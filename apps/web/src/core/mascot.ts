// The mascot image for options (docs/design/ui/v3/mascot/README.md). Rules it keeps for every option:
// - decorative: alt="" and aria-hidden; the status chip beside it (ViewModel.mascot.word) says the status
// - one per screen: check.mjs fails a render with more than one visible [data-lms-mascot]
// - no loop: a one-time entry spring when a pose first appears or changes (base.css .lms-mascot[data-enter]),
//   a short fade under reduced motion; re-rendering the same pose does not replay it
import type { MascotView } from "./types.js";

/** The pose the student last saw enter, shared by every mascot element so re-renders stay still. */
let entered: MascotView["pose"] | null = null;

function show(img: HTMLImageElement, view: MascotView): void {
  img.src = view.src;
  img.dataset.pose = view.pose;
  img.removeAttribute("data-enter");
  if (view.pose === entered) return;
  entered = view.pose;
  void img.offsetWidth; // a reused element needs a style flush so the entry animation starts again
  img.setAttribute("data-enter", "");
}

/** `<img data-lms-mascot class="lms-mascot" alt="" aria-hidden="true">` at `size` CSS px (art is 256px: crisp up to 128px at 2×). */
export function mascotEl(view: MascotView, size: number, opts: { className?: string } = {}): HTMLImageElement {
  const img = document.createElement("img");
  img.className = opts.className ? "lms-mascot " + opts.className : "lms-mascot";
  img.dataset.lmsMascot = "";
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  img.width = size; img.height = size;
  img.decoding = "async"; img.draggable = false;
  // Once entered, moving the element (an option re-parenting it) must not replay the entry.
  img.addEventListener("animationend", e => { if (e.animationName === "lms-mascot-in" || e.animationName === "lms-fade") img.removeAttribute("data-enter"); });
  show(img, view);
  return img;
}

/** Point an existing mascot at a new view: same pose is a no-op, a new pose swaps the image and replays the entry once. */
export function setMascot(img: HTMLImageElement, view: MascotView): void {
  if (img.dataset.pose === view.pose && img.getAttribute("src") === view.src) return;
  show(img, view);
}
