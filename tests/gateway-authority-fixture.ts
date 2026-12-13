import { DatabaseSync } from "node:sqlite";
import { UserIdentityAuthority, type UserIdentityNamespace } from "../workers/gateway/src/durable/user-identity.js";
import { UserSecretAuthority, type UserSecretNamespace } from "../workers/gateway/src/durable/user-secret.js";
import { UserRuntimeDO } from "../workers/gateway/src/durable/user-runtime-do.js";
import { authorityName } from "../workers/gateway/src/durable/authority-scope.js";
import { doSqlPort, type DoStorageLike } from "../workers/gateway/src/durable/do-sql.js";

export function storageFixture() {
  const db = new DatabaseSync(":memory:");
  const storage: DoStorageLike = {
    sql: { exec(query, ...params) {
      const stmt = db.prepare(query);
      const rows = stmt.columns().length ? stmt.all(...params).map(row => ({ ...row })) : (stmt.run(...params), []);
      return { toArray: () => rows };
    } },
    transactionSync(operation) {
      db.exec("BEGIN IMMEDIATE");
      try { const value = operation(); db.exec("COMMIT"); return value; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    },
  };
  return { db, storage, sql: doSqlPort(storage) };
}

export function authorityFixture(secretEnv = { LMS_BOT_MASTER_KEY: Buffer.alloc(32, 7).toString("base64") }) {
  const state = storageFixture();
  let runtime = new UserRuntimeDO(state, secretEnv);
  const identityStores = new Map<string, ReturnType<typeof storageFixture>>();
  const secretStores = new Map<string, ReturnType<typeof storageFixture>>();
  const identities = new Map<string, UserIdentityAuthority>();
  const secrets = new Map<string, UserSecretAuthority>();
  const getStore = (stores: typeof identityStores, id: string) => {
    let store = stores.get(id);
    if (!store) { store = storageFixture(); stores.set(id, store); }
    return store;
  };
  const USER_IDENTITY: UserIdentityNamespace = {
    idFromName: name => ({ toString: () => name }),
    get(id) {
      const name = id.toString();
      let value = identities.get(name);
      if (!value) {
        value = new UserIdentityAuthority(getStore(identityStores, name).sql,
          async tenant => await authorityName("identity", tenant) === name, {
            setSessionFence: (...args) => runtime.setSessionFence(...args),
            revokeSessionFences: (...args) => runtime.revokeSessionFences(...args),
            revokeSessionFence: (...args) => runtime.revokeSessionFence(...args),
          });
        identities.set(name, value);
      }
      return value;
    },
  };
  const USER_SECRET: UserSecretNamespace = {
    idFromName: name => ({ toString: () => name }),
    get(id) {
      const name = id.toString();
      let value = secrets.get(name);
      if (!value) {
        value = new UserSecretAuthority(getStore(secretStores, name).sql, secretEnv,
          async tenant => await authorityName("secret", tenant) === name);
        secrets.set(name, value);
      }
      return value;
    },
  };
  return {
    env: { USER_RUNTIME: { idFromName: (name: string) => name, get: () => runtime }, USER_IDENTITY, USER_SECRET },
    get runtime() { return runtime; }, state, identityStores, secretStores,
    restart() { runtime = new UserRuntimeDO(state, secretEnv); identities.clear(); secrets.clear(); },
    close() { for (const value of [state, ...identityStores.values(), ...secretStores.values()]) value.db.close(); },
  };
}
