import type { SQLiteDatabase } from "expo-sqlite";

type Preferences = { demo: number; app_lock: number };

export async function readPreferences(db: SQLiteDatabase) {
  await db.withTransactionAsync(async () => {
    await db.execAsync(
      "CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY,demo INTEGER NOT NULL)",
    );
    const columns = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info(settings)",
    );
    if (!columns.some((c) => c.name === "app_lock")) {
      await db.execAsync(
        "ALTER TABLE settings ADD COLUMN app_lock INTEGER NOT NULL DEFAULT 0 CHECK(app_lock IN (0,1))",
      );
    }
    await db.runAsync("INSERT OR IGNORE INTO settings(id,demo) VALUES(1,0)");
  });
  const row = await db.getFirstAsync<Preferences>(
    "SELECT demo,app_lock FROM settings WHERE id=1",
  );
  if (!row || ![0, 1].includes(row.app_lock))
    throw Error("Could not read app lock settings.");
  return { demo: !!row.demo, locked: !!row.app_lock };
}

export async function savePreference(
  db: SQLiteDatabase,
  key: "demo" | "app_lock",
  value: boolean,
) {
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      key === "demo"
        ? "UPDATE settings SET demo=? WHERE id=1"
        : "UPDATE settings SET app_lock=? WHERE id=1",
      Number(value),
    );
    if (result.changes !== 1) throw Error("Could not save app preferences.");
  });
}
