import {
  CONNECTION_CAPABILITIES, ROUTE_CAPABILITIES, connectionKindOf, resolveRoute,
  type CapabilityObservation, type ConnectionStatus, type ProviderConnection,
  type RouteCapability, type RouteRefusalCode,
} from "../../../packages/contracts/src/provider-connection.js";
import type { ProviderId } from "../../../packages/contracts/src/model.js";
import type {
  CapabilityReadback, ConnectionStatusReadback, GapCode,
} from "../../../packages/providers/src/connection-service.js";

// Connections UI (unit BK05.2). Design source: LMS_BOT_DELTA_BYOK_
// DECIDER_MEMO §3 — "The Connections surface lets users choose separate
// generation, decision, transcription and voice routes. It shows
// missing capabilities before starting a dependent workflow. Switching
// updates the next-call route revision; in-flight calls retain their
// receipt/billing identity."
//
// The view model consumes BK05.1's ConnectionStatusReadback exactly as
// ConnectionService produces it — no second DTO, no secret material
// (ProviderConnection is nonsecret metadata by contract; the API key
// itself never leaves the BK02 vault, so nothing here can render it).
//
// The embedding connection is selected separately from generation.
// The lecture-stt capability is
// not one of them: it is the pinned lecture profile (selected model,
// OpenRouter connection only), so there is no connection choice to
// offer for it. The 전사 route is the general transcription capability
// — the connection the user picks for dictation and transcription jobs
// — and "voice" mirrors its selection, since voice input is
// transcription work (round-3 rescope: recording + rolling MAI
// transcription, GPT-Live admission rejected, VX08 closed) and is not
// an independent switch — one shared selection, shown in both rows.

export type UiRouteId = "generation" | "decision" | "transcription" | "voice" | "embedding";

export interface UiRouteDef {
  id: UiRouteId;
  label: string;
  capability: RouteCapability;
  /** The route this one shares its selection with, if any. */
  sharedWith: UiRouteId | null;
  /** Whether this row offers its own switch control. */
  switchable: boolean;
}

export const UI_ROUTES: readonly UiRouteDef[] = [
  { id: "generation", label: "생성", capability: "generation", sharedWith: null, switchable: true },
  { id: "decision", label: "결정", capability: "decider", sharedWith: null, switchable: true },
  { id: "transcription", label: "전사", capability: "transcription", sharedWith: null, switchable: true },
  { id: "voice", label: "음성", capability: "transcription", sharedWith: "transcription", switchable: false },
  { id: "embedding", label: "강의 자료 검색용 임베딩", capability: "embedding", sharedWith: null, switchable: true },
];

const CAPABILITY_LABELS: Record<RouteCapability, string> = {
  generation: "생성", decider: "결정", "lecture-stt": "강의 전사", transcription: "전사", image: "이미지",
  embedding: "검색용 임베딩",
};
const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: "OpenAI", anthropic: "Anthropic", openrouter: "OpenRouter", "ssu-baze": "SSU BAZE",
  google: "Google",
};
const STATUS_LABELS: Record<ConnectionStatus, string> = {
  active: "사용 중", paused: "일시 중지", reauth_required: "재인증 필요", disabled: "연결 해제됨",
};
const OBSERVATION_LABELS: Record<CapabilityObservation, string> = {
  verified: "확인됨", unverified: "미확인", unavailable: "사용 불가",
};
const EFFECTIVE_LABELS: Record<CapabilityReadback["effective"], string> = {
  ready: "준비됨", unverified: "미확인", unavailable: "사용 불가", unsupported: "지원 안 함", blocked: "차단됨",
};

export function connectionLabel(connection: ProviderConnection): string {
  const kind = connection.credentialKind === "chatgpt-sign-in" ? "ChatGPT 로그인"
    : connection.credentialKind === "google-oauth" ? "Google 로그인" : "API 키";
  return `${PROVIDER_LABELS[connection.provider]} · ${kind}`;
}

export interface CandidateView {
  connectionId: string;
  label: string;
  status: ConnectionStatus;
  statusLabel: string;
  effective: CapabilityReadback["effective"];
  effectiveLabel: string;
  observation: CapabilityObservation | null;
  observationLabel: string;
  /** resolveRoute resolves this connection for the route today. */
  selectable: boolean;
  selected: boolean;
}

export interface RouteView {
  id: UiRouteId;
  label: string;
  capability: RouteCapability;
  sharedWith: UiRouteId | null;
  switchable: boolean;
  selectedConnectionId: string | null;
  selectedLabel: string | null;
  /** Route revision the next call would freeze, when a route resolves. */
  routeRevision: number | null;
  state: "ready" | "gap";
  gap: { code: GapCode; reason: string } | null;
  candidates: CandidateView[];
}

export interface ConnectionCardView {
  connectionId: string;
  label: string;
  status: ConnectionStatus;
  statusLabel: string;
  credentialVersion: number;
  routeRevision: number;
  capabilities: {
    capability: RouteCapability;
    label: string;
    effective: CapabilityReadback["effective"];
    effectiveLabel: string;
    observationLabel: string;
  }[];
}

export interface ConnectionsView {
  routes: RouteView[];
  connections: ConnectionCardView[];
  /** One entry per UI route currently in a gap, in route order. */
  gaps: { route: UiRouteId; code: GapCode; reason: string }[];
}

export function connectionsView(readback: ConnectionStatusReadback): ConnectionsView {
  const byId = new Map(readback.connections.map(c => [c.connection.connectionId, c]));
  const routes: RouteView[] = UI_ROUTES.map(def => {
    const entry = readback.routes.find(r => r.capability === def.capability);
    const resolved = entry?.resolution?.status === "resolved" ? entry.resolution : null;
    const gapEntry = readback.gaps.find(g => g.capability === def.capability) ?? null;
    const candidates: CandidateView[] = readback.connections.map(read => {
      const cap = read.capabilities.find(c => c.capability === def.capability);
      return {
        connectionId: read.connection.connectionId,
        label: connectionLabel(read.connection),
        status: read.connection.status,
        statusLabel: STATUS_LABELS[read.connection.status],
        effective: cap?.effective ?? "blocked",
        effectiveLabel: EFFECTIVE_LABELS[cap?.effective ?? "blocked"],
        observation: cap?.observation ?? null,
        observationLabel: cap?.observation ? OBSERVATION_LABELS[cap.observation] : "관측 없음",
        selectable: resolveRoute(read.connection, def.capability).status === "resolved",
        selected: entry?.selectedConnectionId === read.connection.connectionId,
      };
    });
    const selected = entry?.selectedConnectionId ? byId.get(entry.selectedConnectionId) : undefined;
    // "ready" follows the service's gap definition: the capability is
    // servable today (some connection resolves for it), whether or not
    // a selection has been made yet. "gap" is reserved for a capability
    // nothing can serve — the state a user must see before dependent
    // work starts.
    const ready = candidates.some(c => c.selectable);
    return {
      id: def.id, label: def.label, capability: def.capability,
      sharedWith: def.sharedWith, switchable: def.switchable,
      selectedConnectionId: entry?.selectedConnectionId ?? null,
      selectedLabel: selected ? connectionLabel(selected.connection) : null,
      routeRevision: resolved ? resolved.routeRevision : null,
      state: ready ? "ready" : "gap",
      gap: ready ? null : gapEntry ? { code: gapEntry.code, reason: gapEntry.reason } : null,
      candidates,
    };
  });
  return {
    routes,
    connections: readback.connections.map(read => ({
      connectionId: read.connection.connectionId,
      label: connectionLabel(read.connection),
      status: read.connection.status,
      statusLabel: STATUS_LABELS[read.connection.status],
      credentialVersion: read.connection.credentialVersion,
      routeRevision: read.connection.routeRevision,
      capabilities: read.capabilities.map(cap => ({
        capability: cap.capability,
        label: CAPABILITY_LABELS[cap.capability],
        effective: cap.effective,
        effectiveLabel: EFFECTIVE_LABELS[cap.effective],
        observationLabel: cap.observation ? OBSERVATION_LABELS[cap.observation] : "관측 없음",
      })),
    })),
    gaps: routes.filter(r => r.state === "gap" && r.gap)
      .map(r => ({ route: r.id, code: r.gap!.code, reason: r.gap!.reason })),
  };
}

export type LocalSwitchResult =
  | { status: "switched"; readback: ConnectionStatusReadback }
  | { status: "refused"; code: RouteRefusalCode | "unknown_connection"; reason: string };

function supportRank(connection: ProviderConnection, capability: RouteCapability): number {
  const kind = connectionKindOf(connection.provider, connection.credentialKind);
  if (kind === null) return 2;
  return CONNECTION_CAPABILITIES[kind][capability] === "unsupported" ? 1 : 0;
}

// Mirrors ConnectionService.statusReadback's gap rule so a locally
// switched snapshot stays shaped like the service's own readback; the
// unit tests hold the two to exact equality after the same switch.
function computeGaps(connections: ProviderConnection[]): ConnectionStatusReadback["gaps"] {
  const gaps: ConnectionStatusReadback["gaps"] = [];
  for (const capability of ROUTE_CAPABILITIES) {
    if (connections.some(c => resolveRoute(c, capability).status === "resolved")) continue;
    if (!connections.length) {
      gaps.push({ capability, code: "no_connection", reason: `no connection registered that could serve ${capability}` });
      continue;
    }
    const ranked = [...connections].sort((a, b) =>
      (supportRank(a, capability) - supportRank(b, capability))
      || ((a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1)));
    const refusal = resolveRoute(ranked[0]!, capability);
    if (refusal.status === "refused") gaps.push({ capability, code: refusal.code, reason: refusal.reason });
  }
  return gaps;
}

// The UI-side counterpart of ConnectionService.switchRoute for the
// static app: the same typed refusal when BK01 will not resolve the
// target (the readback is then returned untouched — in-flight calls
// keep their receipt identity), and on success the selection moves and
// the target's route revision bumps, which is the revision the next
// call freezes. Switching the voice route is the transcription switch:
// they are one shared transcription selection.
export function applyLocalSwitch(
  readback: ConnectionStatusReadback, routeId: UiRouteId, connectionId: string,
): LocalSwitchResult {
  const def = UI_ROUTES.find(r => r.id === routeId);
  const capability = def?.capability ?? "generation";
  const target = readback.connections.find(c => c.connection.connectionId === connectionId)?.connection;
  if (!target)
    return { status: "refused", code: "unknown_connection", reason: `no connection ${connectionId} for this tenant/user` };
  const route = resolveRoute(target, capability);
  if (route.status === "refused") return { status: "refused", code: route.code, reason: route.reason };
  const bumped: ProviderConnection = { ...target, routeRevision: target.routeRevision + 1 };
  const connections = readback.connections.map(read =>
    read.connection.connectionId === connectionId ? { ...read, connection: bumped } : read);
  const routes = ROUTE_CAPABILITIES.map(id => {
    const entry = readback.routes.find(r => r.capability === id);
    if (id === capability || entry?.selectedConnectionId === connectionId)
      return { capability: id, selectedConnectionId: connectionId, resolution: resolveRoute(bumped, id) };
    return entry ?? { capability: id, selectedConnectionId: null, resolution: null };
  });
  return {
    status: "switched",
    readback: { connections, routes, gaps: computeGaps(connections.map(c => c.connection)) },
  };
}

// --- Demo fixture ----------------------------------------------------
// Synthetic connections only (the static app has no live gateway yet):
// an OpenRouter connection serving every route, an OpenAI connection
// for generation, and a ChatGPT sign-in whose granted-only generation
// is still unverified. Built through resolveRoute so the fixture can
// never drift from the registry; a unit test pins that consistency.

function capabilityReadback(connection: ProviderConnection, capability: RouteCapability): CapabilityReadback {
  const kind = connectionKindOf(connection.provider, connection.credentialKind);
  const support = kind === null ? "unsupported" : CONNECTION_CAPABILITIES[kind][capability];
  const observation = connection.capabilityObservations[capability] ?? null;
  const route = resolveRoute(connection, capability);
  const effective: CapabilityReadback["effective"] =
    route.status === "resolved" ? "ready"
    : route.code === "missing_route" ? (observation === "unavailable" ? "unavailable" : "unsupported")
    : route.code === "capability_unverified" ? "unverified"
    : "blocked";
  return { capability, support, observation, verified: observation === "verified", effective };
}

export function demoConnectionReadback(): ConnectionStatusReadback {
  const base = { tenantId: "demo-tenant", userId: "demo-user", pricingRevision: null };
  const connections: ProviderConnection[] = [
    {
      ...base, connectionId: "demo-openrouter", provider: "openrouter", credentialKind: "api-key",
      secretRef: "demo-openrouter", credentialVersion: 1, status: "active",
      capabilityObservations: { generation: "verified", decider: "verified", "lecture-stt": "verified", transcription: "verified" },
      routeRevision: 3,
    },
    {
      ...base, connectionId: "demo-openai", provider: "openai", credentialKind: "api-key",
      secretRef: "demo-openai", credentialVersion: 1, status: "active",
      capabilityObservations: { generation: "verified" }, routeRevision: 1,
    },
    {
      ...base, connectionId: "demo-chatgpt", provider: "openai", credentialKind: "chatgpt-sign-in",
      secretRef: "demo-chatgpt", credentialVersion: 1, status: "active",
      capabilityObservations: {}, routeRevision: 0,
    },
  ];
  const readbacks = connections.map(connection => ({
    connection, capabilities: ROUTE_CAPABILITIES.map(cap => capabilityReadback(connection, cap)),
  }));
  const selected = connections[0]!;
  return {
    connections: readbacks,
    routes: ROUTE_CAPABILITIES.map(capability => ({
      capability, selectedConnectionId: selected.connectionId,
      resolution: resolveRoute(selected, capability),
    })),
    gaps: computeGaps(connections),
  };
}

// --- Rendering ---------------------------------------------------------

/** `word` + 로/으로 by its last syllable (DP03.3 repair r5): 로 after a vowel or a final ㄹ ('API 키로', '연결로'), 으로
 *  after any other final consonant ('계정으로'); a word that does not end in a Hangul syllable keeps the safe '(으)로'. */
export function withRo(word: string): string {
  const code = word.trimEnd().codePointAt(word.trimEnd().length - 1) ?? 0;
  if (code < 0xac00 || code > 0xd7a3) return `${word}(으)로`;
  const final = (code - 0xac00) % 28;
  return `${word}${final === 0 || final === 8 ? "로" : "으로"}`;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, css = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = css;
  return node;
}

export function renderConnections(
  root: HTMLElement, view: ConnectionsView,
  onSwitch: (route: UiRouteId, connectionId: string) => void,
): void {
  const routesPanel = el("section", "", "lms-conn__panel");
  const routesHead = el("div", "", "lms-conn__head");
  routesHead.append(el("h3", "경로 선택"));
  routesPanel.append(routesHead);
  for (const route of view.routes) {
    const row = el("article", "", "lms-conn__row");
    const top = el("div", "", "lms-conn__top");
    top.append(el("strong", route.label),
      route.state === "ready"
        ? el("span", "준비됨", "lms-conn__badge")
        : el("span", "연결 필요", "lms-conn__badge lms-conn__badge--need"));
    row.append(top);
    if (route.state === "ready") {
      row.append(el("p", route.selectedLabel
        ? `현재 경로: ${route.selectedLabel} · 다음 호출 개정 ${route.routeRevision ?? ""}`
        : "선택할 수 있는 연결이 있습니다. 아래에서 이 경로에 쓸 연결을 고르세요.", "lms-conn__text"));
    } else {
      row.append(el("p", route.gap?.reason ?? "선택된 연결이 없습니다.", "lms-conn__text"));
    }
    if (route.sharedWith) {
      row.append(el("p", "음성 입력은 전사 경로를 함께 씁니다. 별도 음성 경로는 없습니다.", "lms-conn__meta"));
    }
    if (route.switchable) {
      const actions = el("div", "", "lms-conn__actions");
      for (const candidate of route.candidates) {
        if (candidate.selected) {
          actions.append(el("span", `${candidate.label} 선택됨`, "lms-conn__meta"));
        } else if (candidate.selectable) {
          const pick = el("button", `${withRo(candidate.label)} 전환`, "lms-link lms-conn__switch");
          pick.type = "button";
          pick.addEventListener("click", () => onSwitch(route.id, candidate.connectionId));
          actions.append(pick);
        } else {
          actions.append(el("span", `${candidate.label} — ${candidate.effectiveLabel}`, "lms-conn__meta"));
        }
      }
      row.append(actions);
    }
    routesPanel.append(row);
  }

  const connectionsPanel = el("section", "", "lms-conn__panel");
  const connectionsHead = el("div", "", "lms-conn__head");
  connectionsHead.append(el("h3", "연결"));
  connectionsPanel.append(connectionsHead);
  if (!view.connections.length) {
    connectionsPanel.append(el("p", "등록된 연결이 없습니다. 연결을 추가하면 경로를 선택할 수 있습니다.", "lms-empty"));
  }
  for (const card of view.connections) {
    const row = el("article", "", "lms-conn__row");
    const top = el("div", "", "lms-conn__top");
    top.append(el("strong", card.label), el("span", card.statusLabel, card.status === "active" ? "lms-conn__badge" : "lms-conn__badge lms-conn__badge--need"));
    row.append(top,
      el("p", `자격증명 v${card.credentialVersion} · 경로 개정 ${card.routeRevision}`, "lms-conn__meta"),
      el("p", card.capabilities.map(c => `${c.label} ${c.effectiveLabel}`).join(" · "), "lms-conn__text"));
    connectionsPanel.append(row);
  }

  root.append(routesPanel, connectionsPanel);
  if (view.gaps.length) {
    const gapsPanel = el("section", "", "lms-conn__panel");
    const gapsHead = el("div", "", "lms-conn__head");
    gapsHead.append(el("h3", "시작 전에 확인할 연결"));
    gapsPanel.append(gapsHead);
    for (const gap of view.gaps) {
      const route = view.routes.find(r => r.id === gap.route);
      const row = el("article", "", "lms-conn__row");
      row.append(el("strong", route?.label ?? gap.route), el("p", gap.reason, "lms-conn__text"));
      gapsPanel.append(row);
    }
    root.append(gapsPanel);
  }
}
