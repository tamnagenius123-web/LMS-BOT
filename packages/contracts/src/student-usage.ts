import { z } from "zod";
import { ROUTE_CAPABILITIES, type RouteCapability } from "./provider-connection.js";

export interface StudentUsage {
  day: string;
  metered: boolean;
  spentUSD: number;
  heldUSD: number;
  capUSD: number | null;
  byRoute: Partial<Record<RouteCapability, number>>;
}

const amount = z.number().nonnegative();
const usage = z.strictObject({
  day: z.iso.date(), metered: z.boolean(), spentUSD: amount, heldUSD: amount,
  capUSD: z.number().positive().nullable(), byRoute: z.partialRecord(z.enum(ROUTE_CAPABILITIES), amount),
}).refine(row => row.metered || (row.capUSD === null && row.spentUSD === 0 && row.heldUSD === 0
  && Object.keys(row.byRoute).length === 0));

export function parseStudentUsage(value: unknown): StudentUsage | null {
  const result = usage.safeParse(value);
  return result.success ? result.data : null;
}
