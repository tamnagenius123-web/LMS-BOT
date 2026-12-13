// Types for fixture-markers.mjs (a plain Node script shared by check.mjs and the unit tests).
import type { DemoFixtures } from "../src/core/types.js";

export declare function markersOf(f: DemoFixtures): string[];
export declare function fixtureMarkers(): Promise<string[]>;
export declare function markerHits(text: string, markers: readonly string[]): string[];
