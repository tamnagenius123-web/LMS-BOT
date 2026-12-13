import { z } from "zod";
import { ROUTE_CAPABILITIES, type RouteCapability } from "./provider-connection.js";

export interface StudentUsage {
  day: string;
  metered: boolean;
  spentUSD: number;
  heldUSD: number;
  /** The daily cap the counter enforces today: a writer's explicit cap, else the default (BK04.1). */
  capUSD: number;
  capSource: "default" | "explicit";
  /** A paid call was refused today at the daily cap; paid calls reopen on the next Seoul day. */
  capReached: boolean;
  byRoute: Partial<Record<RouteCapability, number>>;
}

const amount = z.number().nonnegative();
const usage = z.strictObject({
  day: z.iso.date(), metered: z.boolean(), spentUSD: amount, heldUSD: amount,
  capUSD: z.number().positive(), capSource: z.enum(["default", "explicit"]), capReached: z.boolean(),
  byRoute: z.partialRecord(z.enum(ROUTE_CAPABILITIES), amount),
}).refine(row => row.metered || (row.capSource === "default" && !row.capReached && row.spentUSD === 0 && row.heldUSD === 0
  && Object.keys(row.byRoute).length === 0));

export function parseStudentUsage(value: unknown): StudentUsage | null {
  const result = usage.safeParse(value);
  return result.success ? result.data : null;
}
