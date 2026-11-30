// STUDENT_OVERVIEW's production source (BE06): the collector's
// committed timetable read model, reached over the COLLECTOR service
// binding (DP01 declares it in the gateway's wrangler.toml). The
// collector answers 200 with the projected overview, or JSON null when
// nothing has been committed for the principal yet; any other outcome
// is a failed read, which the overview handler turns into its truthful
// 503 — never into fixture data dressed as a timetable.
export interface CollectorBindingLike {
  fetch(request: Request): Promise<Response>;
}

const COLLECTOR_OVERVIEW_URL = "https://collector.internal/internal/student-overview";

export function collectorOverviewPort(collector: CollectorBindingLike) {
  return {
    async readOverview(tenantId: string, userId: string): Promise<unknown> {
      const response = await collector.fetch(new Request(COLLECTOR_OVERVIEW_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantId, userId }),
      }));
      if (response.status !== 200)
        throw new Error(`collector overview read answered ${response.status}`);
      return response.json();
    },
  };
}
