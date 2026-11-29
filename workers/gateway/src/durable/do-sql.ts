import type { SqlPort } from "../../../../packages/vault/src/sql.js";

// The slice of the Durable Object storage surface the adapter uses,
// declared locally so worker code typechecks without the Workers type
// package. The runtime objects are ctx.storage.sql and ctx.storage.
export interface SqlExecResultLike {
  toArray(): Record<string, unknown>[];
}

export interface SqlStorageLike {
  exec(query: string, ...params: (string | number | null)[]): SqlExecResultLike;
}

export interface DoStorageLike {
  sql: SqlStorageLike;
  transactionSync<T>(operation: () => T): T;
}

// SqlPort over Durable Object SQLite. The storage engine already gives
// single-threaded, strongly consistent execution per object, so run/rows
// map straight onto exec and transaction onto transactionSync.
export function doSqlPort(storage: DoStorageLike): SqlPort {
  return {
    run: (statement, ...values) => {
      storage.sql.exec(statement, ...values);
    },
    rows: (statement, ...values) => storage.sql.exec(statement, ...values).toArray(),
    transaction: (operation) => storage.transactionSync(operation),
  };
}
