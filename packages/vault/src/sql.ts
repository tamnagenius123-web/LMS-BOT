export type SqlValue = string | number | null;
export interface SqlPort {
  run(sql: string, ...values: SqlValue[]): void;
  rows(sql: string, ...values: SqlValue[]): Record<string, unknown>[];
  // Synchronous only: the operation must not await. A thrown error rolls back.
  transaction<T>(operation: () => T): T;
}
