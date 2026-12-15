// Commit each SQLite image atomically. Reject stale writers instead of losing another tab's work.
function connect() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("kosh-local", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("ledgers");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function read(storage, name) {
  return new Promise((resolve, reject) => {
    const r = storage.transaction("ledgers").objectStore("ledgers").get(name);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function persist(storage, name, revision, bytes) {
  return new Promise((resolve, reject) => {
    const tx = storage.transaction("ledgers", "readwrite");
    const store = tx.objectStore("ledgers"),
      r = store.get(name);
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        tx.error || Error("Ledger changed in another tab. Reload to continue."),
      );
    r.onsuccess = () => {
      if ((r.result?.revision ?? 0) !== revision) {
        tx.abort();
        return;
      }
      store.put({ revision: revision + 1, bytes }, name);
    };
  });
}
async function openBrowserStore(SQL, name, legacy) {
  const storage = await connect();
  const saved = await read(storage, name);
  let revision = saved?.revision ?? 0;
  let snapshot =
    saved?.bytes ??
    (legacy
      ? Uint8Array.from(atob(legacy), (c) => c.charCodeAt(0))
      : undefined);
  let db = new SQL.Database(snapshot);
  const rows = (query, args) => {
    const stmt = db.prepare(query);
    try {
      stmt.bind(args);
      const result = [];
      while (stmt.step()) result.push(stmt.getAsObject());
      return result;
    } finally {
      stmt.free();
    }
  };
  return {
    execAsync: async (query) => {
      db.exec(query);
    },
    runAsync: async (query, ...args) => {
      db.run(query, args);
      return { changes: db.getRowsModified() };
    },
    getFirstAsync: async (query, ...args) => rows(query, args)[0] ?? null,
    getAllAsync: async (query, ...args) => rows(query, args),
    closeAsync: async () => {
      db.close();
      storage.close();
    },
    withTransactionAsync: async (work) => {
      db.run("BEGIN");
      try {
        await work();
        db.run("COMMIT");
      } catch (error) {
        db.run("ROLLBACK");
        throw error;
      }
      try {
        const bytes = db.export();
        if (
          revision &&
          snapshot.length === bytes.length &&
          bytes.every((x, i) => x === snapshot[i])
        )
          return;
        await persist(storage, name, revision, bytes);
        revision++;
        snapshot = bytes;
      } catch (error) {
        db.close();
        db = new SQL.Database(snapshot);
        throw error;
      }
    },
  };
}
module.exports = { openBrowserStore };
