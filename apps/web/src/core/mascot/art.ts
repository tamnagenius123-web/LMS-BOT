// The six mascot poses, 256px WebP (from docs/design/ui/v3/mascot/stickers/*.png, 512px), inlined by build.mjs as
// data URLs. Only context.ts imports this, so the DOM-free model and its tests never load image files.
import type { MascotArt } from "../types.js";
import done from "./done.webp";
import idleWave from "./idle-wave.webp";
import oops from "./oops.webp";
import reading from "./reading.webp";
import sleepy from "./sleepy.webp";
import waitingYou from "./waiting-you.webp";

export const MASCOT_ART: MascotArt = { "idle-wave": idleWave, reading, "waiting-you": waitingYou, done, oops, sleepy };
