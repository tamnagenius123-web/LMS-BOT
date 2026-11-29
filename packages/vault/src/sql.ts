export type SqlValue = string | number | null;
export interface SqlPort {
  run(sql: string, ...values: SqlValue[]): void;
  rows(sql: string, ...values: SqlValue[]): Record<string, unknown>[];
  transaction<T>(operation: () => T): T;
}
