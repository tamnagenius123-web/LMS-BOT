import { createHash } from "node:crypto";
import type { SlideSpec } from "./slide-html.js";

// SK03 explicit profile (SK03.3, memo slice D1). DESIGN.md presupposes a
// profile it does not itself spell out: the font profile, the per-target
// profiles and the reserved-group serialization. This file is that
// profile as a typed, hash-pinned contract. A DeckSpec names the exact
// profile it was authored against; the SK03.4 compiler consumes it.
// Values DESIGN.md leaves blank are typed "unspecified" markers.

export interface Unspecified {
  kind: "unspecified";
  question: string;
  source: string;
}

type TokenGroup = "colors" | "typography" | "rounded" | "spacing" | "components";
export type TokenRef = `${TokenGroup}.${string}`;

export interface PinnedSource {
  path: string;
  version: string;
  sha256: string;
}

export interface FontProfile {
  families: { latin: string; ko: string; numeric: string };
  scripts: { latin: readonly TokenRef[]; ko: readonly TokenRef[] };
  numeric: TokenRef;
  hangul: { tracking: "normal"; wordBreak: "keep-all" };
  negativeTracking: "forbidden";
  serif: "unapproved-extension";
  targets: {
    html: { face: "record-loaded-faces" };
    slides: { face: Unspecified };
    pptx: { face: Unspecified };
  };
}

export interface SerializationProfile {
  reservedGroups: { scale: TokenRef; roles: TokenRef; rolesDark: TokenRef };
  defaultMode: "paper";
  modeOverlays: { ink: TokenRef };
  recipesReferenceOnly: TokenRef;
  unknownProfileConsumer: "refuse";
  canonicalCliCompatibility: Unspecified;
}

interface TargetBase {
  posterRequired: true;
  motionDependentMeaning: "refused";
}

export interface HtmlTargetProfile extends TargetBase {
  role: "authoring-reference";
  geometry: { unit: "px"; width: TokenRef; height: TokenRef };
  motion: "enhance";
  threeD: "enhance";
}

export interface SlidesTargetProfile extends TargetBase {
  role: "collaboration";
  geometry: Unspecified;
  motion: "static-frame";
  threeD: "poster-frame";
}

export interface PptxTargetProfile extends TargetBase {
  role: "export-adapter";
  geometry: { unit: "in"; pxPerInch: number; ptPerPx: number };
  motion: "static-frame";
  threeD: "poster-frame";
}

export interface Sk03Profile {
  contractVersion: string;
  sources: { design: PinnedSource; legacyTokens: PinnedSource };
  font: FontProfile;
  serialization: SerializationProfile;
  targets: { html: HtmlTargetProfile; slides: SlidesTargetProfile; pptx: PptxTargetProfile };
}

export interface ProfilePin {
  contractVersion: string;
  sha256: string;
}

export interface DeckSpec {
  profile: ProfilePin;
  slides: readonly SlideSpec[];
}

const DESIGN = "docs/design/sk03-design/DESIGN.md";
const unspecified = (question: string, source: string): Unspecified => ({ kind: "unspecified", question, source });
const scripted = (script: "latin" | "ko"): TokenRef[] =>
  ["display", "title", "heading", "subheading", "body", "small", "caption", "kicker", "stat"].map(
    role => `typography.${role}-${script}` as TokenRef,
  );

export const SK03_PROFILE: Sk03Profile = {
  contractVersion: "0.2.0-draft.1",
  sources: {
    design: { path: DESIGN, version: "0.2.0-draft.1", sha256: "e988e029969718487b7d43759b8f815e4e95f053c295839cd5c75f6709def381" },
    legacyTokens: { path: "docs/design/sk03-design/tokens.v0.1.0.json", version: "0.1.0", sha256: "47593ab19dab677002d7a11593d063b3544fee752d318389f79776955f9ac0af" },
  },
  font: {
    families: { latin: "Inter", ko: "Pretendard", numeric: "JetBrains Mono" },
    scripts: { latin: scripted("latin"), ko: scripted("ko") },
    numeric: "typography.numeric",
    hangul: { tracking: "normal", wordBreak: "keep-all" },
    negativeTracking: "forbidden",
    serif: "unapproved-extension",
    targets: {
      html: { face: "record-loaded-faces" },
      slides: {
        face: unspecified(
          "Which replacement face does Google Slides use for Inter/Pretendard/JetBrains Mono, and how is it recorded?",
          `${DESIGN} Typography (font availability) and Do's and Don'ts (visible blank: loaded/export font profiles)`,
        ),
      },
      pptx: {
        face: unspecified(
          "Which face does the PPTX export record for each family, given that naming Pretendard is not proof the recipient has it?",
          `${DESIGN} Typography (font availability) and Do's and Don'ts (visible blank: loaded/export font profiles)`,
        ),
      },
    },
  },
  serialization: {
    reservedGroups: { scale: "components.scale", roles: "components.roles", rolesDark: "components.roles-dark" },
    defaultMode: "paper",
    modeOverlays: { ink: "components.roles-dark" },
    recipesReferenceOnly: "components.roles",
    unknownProfileConsumer: "refuse",
    canonicalCliCompatibility: unspecified(
      "Does the canonical DESIGN.md CLI offer a native role/mode mechanism that should replace this reserved-group profile?",
      `${DESIGN} Overview (reserved-group serialization) and Do's and Don'ts (visible blank: canonical CLI/profile compatibility)`,
    ),
  },
  targets: {
    html: {
      role: "authoring-reference",
      geometry: { unit: "px", width: "spacing.canvas-width", height: "spacing.canvas-height" },
      motion: "enhance",
      threeD: "enhance",
      posterRequired: true,
      motionDependentMeaning: "refused",
    },
    slides: {
      role: "collaboration",
      geometry: unspecified(
        "What are the actual Google Slides page dimensions and the uniform scale from the 1280x720 canonical canvas?",
        `${DESIGN} Layout (Google Slides uses the actual target page dimensions) and Do's and Don'ts (visible blank: actual target measurements)`,
      ),
      motion: "static-frame",
      threeD: "poster-frame",
      posterRequired: true,
      motionDependentMeaning: "refused",
    },
    pptx: {
      role: "export-adapter",
      geometry: { unit: "in", pxPerInch: 96, ptPerPx: 0.75 },
      motion: "static-frame",
      threeD: "poster-frame",
      posterRequired: true,
      motionDependentMeaning: "refused",
    },
  },
};

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("profile numbers must be finite");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(",")}}`;
  }
  throw new Error("profile values must be JSON");
}

export function sk03ProfileHash(profile: Sk03Profile): string {
  return createHash("sha256").update(canonicalJson(profile)).digest("hex");
}

export const SK03_PROFILE_PIN: ProfilePin = {
  contractVersion: "0.2.0-draft.1",
  sha256: "0520277c21bb8bf59ac35f0ec6378dfdeede1ccbe9afefb60d965849cb39d6cd",
};

function walk(value: unknown, path: string[], visit: (value: unknown, path: string[]) => void): void {
  visit(value, path);
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) walk(item, [...path, key], visit);
  }
}

const TOKEN_REF = /^(colors|typography|rounded|spacing|components)\./;

export function profileReferences(profile: Sk03Profile): string[] {
  const refs = new Set<string>();
  walk(profile, [], value => {
    if (typeof value === "string" && TOKEN_REF.test(value)) refs.add(value);
  });
  return [...refs];
}

export function listUnspecified(profile: Sk03Profile): Array<Unspecified & { path: string }> {
  const blanks: Array<Unspecified & { path: string }> = [];
  walk(profile, [], (value, path) => {
    if (value && typeof value === "object" && (value as { kind?: unknown }).kind === "unspecified") {
      blanks.push({ ...(value as Unspecified), path: path.join(".") });
    }
  });
  return blanks;
}

/** Any deck shape that pins a profile (the format-neutral DeckSpec or a template deck such as minimal-report). */
export function resolveDeckProfile(deck: { profile: ProfilePin; slides: readonly unknown[] },
  registry: readonly Sk03Profile[] = [SK03_PROFILE]): Sk03Profile {
  if (!deck.slides.length) throw new Error("a deck needs a slide");
  if (!/^[0-9a-f]{64}$/.test(deck.profile.sha256)) throw new Error("a deck profile pin needs a sha256");
  const profile = registry.find(entry => entry.contractVersion === deck.profile.contractVersion);
  if (!profile) throw new Error(`unknown SK03 profile ${deck.profile.contractVersion}`);
  if (sk03ProfileHash(profile) !== deck.profile.sha256) throw new Error("deck profile hash does not match the filed profile");
  return profile;
}
