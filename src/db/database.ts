import type * as SQLite from "expo-sqlite";
import {
  Config,
  Item,
  Tx,
  Weights,
  Entry,
  SyncCategory,
  balanceDifference,
  money,
  validAmount,
  vaultDepositLabel,
  nextRelease,
  validUpi,
} from "../types";
import {
  predictSavingsSplit,
  trainFromUserFeedback,
} from "../ml/adaptiveSplitter";
import { parseBankSms } from "../services/smsParser";
import { apps, paymentQuery, PendingPayment } from "../services/upiService";
import { categories } from "../services/merchantQr";
type DB = SQLite.SQLiteDatabase;
export const uid = () => Date.now() + "-" + Math.random().toString(36).slice(2);
async function record(
  db: DB,
  id: string,
  account: "A" | "B",
  type: Tx["type"],
  amount: number,
  merchant: string,
  category: Tx["category"],
  timestamp: number,
  source: string,
) {
  await db.runAsync(
    "INSERT INTO transactions (id,type,amount,merchant,category,timestamp,is_recurring,account,source) VALUES (?,?,?,?,?,?,?,?,?)",
    id,
    type,
    amount,
    merchant,
    category,
    timestamp,
    Number(category === "RECURRING_BILL"),
    account,
    source,
  );
}
async function seed(db: DB) {
  const now = new Date();
  await record(
    db,
    "opening",
    "B",
    "CREDIT",
    15600,
    "Opening savings",
    "VAULT_TRANSFER",
    +now - 95 * 86400000,
    "sample",
  );
  for (let month = 2; month >= 0; month--) {
    for (let day = 1; day <= 31; day++) {
      const date = new Date(now.getFullYear(), now.getMonth() - month, day, 0);
      if (date > now || date.getDate() !== day) break;
      const add = (
        name: string,
        n: number,
        cat: Tx["category"] = "ESSENTIAL",
        type: Tx["type"] = "DEBIT",
      ) => record(db, uid(), "A", type, n, name, cat, +date, "sample");
      if (day === 1)
        await add("Monthly allowance", 12500, "ESSENTIAL", "CREDIT");
      if (day === 3) await add("Housing", 5200, "RECURRING_BILL");
      if (day === 22) await add("Internet", 589);
      if (day % 7 === 0) await add("Transit", 300);
      if (day % 4 === 0) await add("Market", 180 + day);
      else await add("Lunch", 75 + (day % 3) * 10);
      if (day % 5 === 0)
        await add(day % 2 ? "Takeaway" : "Cafe", 205 + day, "IMPULSE");
    }
  }
}
export async function openStore(demo: boolean) {
  const db = await (
    await import("expo-sqlite")
  ).openDatabaseAsync(demo ? "kosh-demo.db" : "kosh.db");
  return initialize(db, demo);
}
const transactionsTable = `CREATE TABLE IF NOT EXISTS transactions(
  id TEXT PRIMARY KEY,type TEXT CHECK(type IN ('CREDIT','DEBIT')),amount REAL CHECK(amount>0),
  merchant TEXT,category TEXT CHECK(category IN ('ESSENTIAL','RECURRING_BILL','IMPULSE','VAULT_TRANSFER','VAULT_DEPOSIT')),
  timestamp INTEGER,is_recurring INTEGER,account TEXT,source TEXT,upi_app TEXT,utr TEXT,spend_category TEXT
)`;
export async function initialize(db: DB, demo: boolean) {
  await db.execAsync(
    "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;",
  );
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
 CREATE TABLE IF NOT EXISTS user_config(id INTEGER PRIMARY KEY CHECK(id=1),bankA_label TEXT,bankB_upi_id TEXT,bankB_label TEXT,drip_mode TEXT CHECK(drip_mode IN ('DAILY','WEEKLY')),drip_amount REAL,onboarding_complete INTEGER,bankA_upi_id TEXT,next_drip INTEGER,alerts_package TEXT,account_suffix TEXT);
 ${transactionsTable};
 CREATE TABLE IF NOT EXISTS ml_weights(id INTEGER PRIMARY KEY CHECK(id=1),base_save_ratio REAL DEFAULT 0.55,burn_sensitivity REAL DEFAULT 1.0,safety_buffer_multiplier REAL DEFAULT 1.15,samples_learned INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS transfer_queue(id TEXT PRIMARY KEY,credit_amount REAL,recommended_lock REAL,final_lock REAL,status TEXT CHECK(status IN ('QUEUED_OFFLINE','AWAITING_UPI','COMPLETED','DISMISSED')),created_at INTEGER,kind TEXT,payee TEXT,launched INTEGER DEFAULT 0,reason TEXT,confidence REAL,trained INTEGER DEFAULT 0);
 INSERT OR IGNORE INTO ml_weights(id) VALUES(1);`);
    for (const [table, column] of [
      ["user_config", "last_upi_app"],
      ["transactions", "spend_category"],
    ]) {
      const info = await db.getAllAsync<{ name: string }>(
        "PRAGMA table_info(" + table + ")",
      );
      if (!info.some((x) => x.name === column))
        await db.execAsync(
          "ALTER TABLE " + table + " ADD COLUMN " + column + " TEXT",
        );
    }
    const schema = await db.getFirstAsync<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type='table' AND name='transactions'",
    );
    // SQLite requires a rebuild to expand CHECK. Copy before installing the balance trigger.
    if (
      schema &&
      (!schema.sql.includes("VAULT_DEPOSIT") || !schema.sql.includes("upi_app"))
    ) {
      const fields =
        "rowid,id,type,amount,merchant,category,timestamp,is_recurring,account,source,spend_category";
      await db.execAsync(`
        DROP TRIGGER IF EXISTS post_balance;
        ALTER TABLE transactions RENAME TO transactions_legacy;
        ${transactionsTable};
        INSERT INTO transactions (${fields}) SELECT ${fields} FROM transactions_legacy;
        DROP TABLE transactions_legacy;
      `);
    }
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS tx_time ON transactions(timestamp DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS unique_utr ON transactions(utr) WHERE utr IS NOT NULL;
      CREATE TABLE IF NOT EXISTS pending_payment (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), id TEXT UNIQUE NOT NULL,
        flowType TEXT NOT NULL,amount REAL NOT NULL,payeeName TEXT NOT NULL,payeeUpiId TEXT NOT NULL,
        category TEXT NOT NULL,selectedApp TEXT NOT NULL,createdAt INTEGER NOT NULL,rawQr TEXT,queueId TEXT,note TEXT
      );
      UPDATE transfer_queue SET launched=0,status='DISMISSED' WHERE kind NOT IN ('LOCK','DRIP','MANUAL','ESSENTIAL','IMPULSE') AND launched=1;
    `);
    const columns = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info(user_config)",
    );
    for (const { name } of columns) {
      if (/^[a-z]+_key_id$/i.test(name))
        await db.execAsync("ALTER TABLE user_config DROP COLUMN " + name);
    }
    if (!columns.some((c) => c.name === "account_mode"))
      await db.execAsync(
        "ALTER TABLE user_config ADD COLUMN account_mode TEXT NOT NULL DEFAULT 'TWO_ACCOUNT' CHECK(account_mode IN ('TWO_ACCOUNT','SINGLE_ACCOUNT'))",
      );
    if (!columns.some((c) => c.name === "monthly_essentials"))
      await db.execAsync(
        "ALTER TABLE user_config ADD COLUMN monthly_essentials REAL NOT NULL DEFAULT 0",
      );
    for (const [key, type] of Object.entries({
      bankA_last4: "TEXT NOT NULL DEFAULT ''",
      bankB_last4: "TEXT NOT NULL DEFAULT ''",
      auto_sms_enabled: "INTEGER NOT NULL DEFAULT 0",
      auto_notif_enabled: "INTEGER NOT NULL DEFAULT 0",
      last_auto_event_at: "TEXT",
      last_auto_label: "TEXT",
    })) {
      if (!columns.some((c) => c.name === key)) {
        await db.execAsync(
          "ALTER TABLE user_config ADD COLUMN " + key + " " + type,
        );
        if (key === "bankA_last4")
          await db.execAsync(
            "UPDATE user_config SET bankA_last4=account_suffix WHERE account_suffix GLOB '[0-9][0-9][0-9][0-9]'",
          );
      }
    }
    const txColumns = await db.getAllAsync<{ name: string }>(
      "PRAGMA table_info(transactions)",
    );
    if (!txColumns.some((c) => c.name === "fingerprint"))
      await db.execAsync(
        "ALTER TABLE transactions ADD COLUMN fingerprint TEXT",
      );
    if (!txColumns.some((c) => c.name === "affects_balance"))
      await db.execAsync(
        "DROP TRIGGER IF EXISTS post_balance; ALTER TABLE transactions ADD COLUMN affects_balance INTEGER NOT NULL DEFAULT 1",
      );
    // Rebuild once for existing ledgers. Keep amounts in integer paise thereafter.
    await db.execAsync(`
    CREATE TABLE IF NOT EXISTS balances(account TEXT PRIMARY KEY, paise INTEGER NOT NULL);
    INSERT OR IGNORE INTO balances SELECT 'A',COALESCE(SUM(ROUND(amount*100)*CASE type WHEN 'CREDIT' THEN 1 ELSE -1 END),0) FROM transactions WHERE affects_balance=1 AND account='A';
    INSERT OR IGNORE INTO balances SELECT 'B',COALESCE(SUM(ROUND(amount*100)*CASE type WHEN 'CREDIT' THEN 1 ELSE -1 END),0) FROM transactions WHERE affects_balance=1 AND account='B';
    CREATE TRIGGER IF NOT EXISTS post_balance AFTER INSERT ON transactions WHEN NEW.affects_balance=1 BEGIN
    UPDATE balances SET paise=paise+ROUND(NEW.amount*100)*CASE NEW.type WHEN 'CREDIT' THEN 1 ELSE -1 END WHERE account=NEW.account;
    END;
    `);
    const result = await db.runAsync(
      "INSERT OR IGNORE INTO user_config (id,bankA_label,bankB_upi_id,bankB_label,drip_mode,drip_amount,onboarding_complete,bankA_upi_id,next_drip,alerts_package,account_suffix) VALUES (1,?,?,?,?,?,?,?,?,?,?)",
      demo ? "Sample spending" : "",
      demo ? "savings@example" : "",
      demo ? "Sample savings" : "",
      "DAILY",
      demo ? 250 : 0,
      +demo,
      demo ? "daily@example" : "",
      nextRelease("DAILY"),
      "",
      "",
    );
    if (result.changes && demo) await seed(db);
  });
  return db;
}
export async function read(db: DB) {
  const config = (await db.getFirstAsync<Config>("SELECT * FROM user_config"))!;
  const weights = (await db.getFirstAsync<Weights>(
    "SELECT * FROM ml_weights",
  ))!;
  const rows = await db.getAllAsync<Tx>(
    "SELECT * FROM transactions ORDER BY timestamp DESC,rowid DESC",
  );
  const queue = await db.getAllAsync<Item>(
    "SELECT * FROM transfer_queue WHERE status IN ('QUEUED_OFFLINE','AWAITING_UPI') ORDER BY launched DESC,created_at",
  );
  const balance = (await db.getFirstAsync<{ A: number; B: number }>(
    "SELECT a.paise/100.0 A,b.paise/100.0 B FROM balances a,balances b WHERE a.account='A' AND b.account='B'",
  ))!;
  const pending = await db.getFirstAsync<PendingPayment>(
    "SELECT * FROM pending_payment WHERE singleton=1",
  );
  return { config, weights, rows, queue, pending, balance: { ...balance } };
}
export type Data = Awaited<ReturnType<typeof read>>;
export async function saveConfig(db: DB, c: Config, a: number, b: number) {
  const single = c.account_mode === "SINGLE_ACCOUNT";
  if (single) c = { ...c, bankB_label: "Virtual Vault", bankB_upi_id: "" };
  if (
    !(c.monthly_essentials === 0 || validAmount(c.monthly_essentials)) ||
    !c.bankA_label.trim() ||
    !c.bankB_label.trim() ||
    !validUpi(c.bankA_upi_id) ||
    (!single && !validUpi(c.bankB_upi_id)) ||
    c.bankA_upi_id.toLowerCase() === c.bankB_upi_id.toLowerCase() ||
    !(c.drip_amount === 0 || validAmount(c.drip_amount)) ||
    ![a, b].every((x) => x === 0 || validAmount(x))
  )
    throw Error(
      single
        ? "Check your bank name, UPI ID and amounts."
        : "Check account labels, two distinct UPI IDs and amounts.",
    );
  if (single) c = { ...c, bankB_last4: "" };
  if (
    [c.bankA_last4, c.bankB_last4].some((v) => v && !/^\d{4}$/.test(v)) ||
    (c.bankA_last4 && c.bankA_last4 === c.bankB_last4)
  )
    throw Error(
      "Use different four-digit account endings or leave them blank.",
    );
  const { config: old, queue, pending } = await read(db);
  if (
    queue.some((q) => q.kind === "DRIP") &&
    (old.drip_amount !== c.drip_amount || old.drip_mode !== c.drip_mode)
  ) {
    throw Error(
      "Release or skip the due drip on Home before changing the schedule.",
    );
  }

  if (old.account_mode !== c.account_mode) {
    if (
      pending ||
      queue.some((q) => q.launched || !["LOCK", "DRIP"].includes(q.kind))
    )
      throw Error("Review the pending payment before switching accounts.");
    // Only retarget unstarted recommendations. Completed transfers keep their history.
    await db.runAsync(
      "UPDATE transfer_queue SET payee=CASE kind WHEN 'LOCK' THEN ? ELSE ? END WHERE kind IN ('LOCK','DRIP') AND launched=0 AND status IN ('QUEUED_OFFLINE','AWAITING_UPI')",
      c.bankB_upi_id,
      single ? "" : c.bankA_upi_id,
    );
  } else if (
    (queue.length || pending) &&
    (old.bankA_upi_id !== c.bankA_upi_id || old.bankB_upi_id !== c.bankB_upi_id)
  )
    throw Error("Resolve pending transfers before changing UPI IDs.");
  if (!old.onboarding_complete) {
    if (single) {
      if (b > a)
        throw Error("Protected funds cannot exceed your bank balance.");
      a = balanceDifference(a, b);
    }
    if (a)
      await record(
        db,
        "openA",
        "A",
        "CREDIT",
        a,
        "Opening balance",
        "ESSENTIAL",
        Date.now(),
        "opening",
      );
    if (b)
      await record(
        db,
        "openB",
        "B",
        "CREDIT",
        b,
        "Opening balance",
        "VAULT_TRANSFER",
        Date.now(),
        "opening",
      );
  }
  await db.runAsync(
    "UPDATE user_config SET bankA_last4=?,bankB_last4=?,account_mode=?,bankA_label=?,bankB_label=?,bankA_upi_id=?,bankB_upi_id=?,drip_mode=?,drip_amount=?,onboarding_complete=1,next_drip=?,alerts_package=?,account_suffix=?,monthly_essentials=?",
    c.bankA_last4,
    c.bankB_last4,
    c.account_mode,
    c.bankA_label,
    c.bankB_label,
    c.bankA_upi_id,
    c.bankB_upi_id,
    c.drip_mode,
    c.drip_amount,
    old.drip_mode === c.drip_mode && old.drip_amount === c.drip_amount
      ? old.next_drip
      : nextRelease(c.drip_mode),
    c.alerts_package,
    c.account_suffix,
    c.monthly_essentials,
  );
}
async function enqueue(
  db: DB,
  id: string,
  kind: Item["kind"],
  n: number,
  payee: string,
  online: boolean,
  credit = n,
  reason = "",
  score = 0,
) {
  await db.runAsync(
    "INSERT INTO transfer_queue VALUES(?,?,?,?,?,?,?,?,0,?,?,0)",
    id,
    credit,
    n,
    n,
    online ? "AWAITING_UPI" : "QUEUED_OFFLINE",
    Date.now(),
    kind,
    payee,
    reason,
    score,
  );
}
export async function reconcileBankA(
  db: DB,
  tracked: number,
  actual: number,
  category: SyncCategory,
) {
  if (actual !== 0 && !validAmount(actual))
    throw Error("Enter a valid balance of zero or more.");
  const { config, balance } = await read(db);
  const single = config.account_mode === "SINGLE_ACCOUNT";
  if (
    !config.onboarding_complete ||
    tracked !== (single ? money(balance.A + balance.B) : balance.A)
  )
    throw Error("Bank A changed. Review the latest balance before syncing.");
  const diff = balanceDifference(actual, tracked);
  if (!diff) return;
  if (diff < 0 && category !== "IMPULSE" && category !== "ESSENTIAL")
    throw Error("Choose Impulse or Essential.");
  // Exhaust spendable first when an actual bank outflow reached protected funds.
  const protectedLoss = single
    ? Math.max(0, balanceDifference(balance.B, actual))
    : 0;
  if (protectedLoss)
    await record(
      db,
      uid(),
      "B",
      "DEBIT",
      protectedLoss,
      "Balance Sync · " + config.bankA_label,
      category,
      Date.now(),
      "balance_sync",
    );
  const adjustment = balanceDifference(Math.abs(diff), protectedLoss);
  if (!adjustment) return;
  await record(
    db,
    uid(),
    "A",
    diff < 0 ? "DEBIT" : "CREDIT",
    adjustment,
    "Balance Sync · " + config.bankA_label,
    diff < 0 ? category : "ESSENTIAL",
    Date.now(),
    "balance_sync",
  );
}
export async function beginFunding(
  db: DB,
  id: string,
  amount: number,
  payee: string,
  note: string,
  log: boolean,
) {
  const { config: c, balance, queue } = await read(db);
  if (
    !c.onboarding_complete ||
    !validUpi(payee) ||
    payee !== c.bankB_upi_id ||
    !validAmount(amount) ||
    amount > balance.A ||
    queue.some((q) => q.launched)
  )
    throw Error("Check Bank A funds, Vault UPI ID and pending transfers.");
  const description = log
    ? c.bankA_label +
      " → " +
      c.bankB_label +
      " · " +
      (note.trim() || "Manual Vault Transfer")
    : "";
  await enqueue(db, id, "MANUAL", amount, payee, true, amount, description);
  await db.runAsync("UPDATE transfer_queue SET launched=1 WHERE id=?", id);
}
export async function topUpVault(
  db: DB,
  amount: number,
  note: string,
  log = true,
) {
  if (!validAmount(amount)) throw Error("Enter a valid deposit amount.");
  if (log) {
    // post_balance credits Bank B in the same statement.
    return record(
      db,
      uid(),
      "B",
      "CREDIT",
      amount,
      note.trim() || vaultDepositLabel,
      "VAULT_DEPOSIT",
      Date.now(),
      "manual",
    );
  }
  const result = await db.runAsync(
    "UPDATE balances SET paise=paise+? WHERE account='B'",
    Math.round(amount * 100),
  );
  if (result.changes !== 1) throw Error("Vault balance unavailable.");
}
export async function ingest(
  db: DB,
  text: string | Entry,
  online: boolean,
  id = uid(),
  automatic = false,
  at = Date.now(),
) {
  const t =
    typeof text === "string"
      ? parseBankSms(text)
      : { ...text, account: undefined };
  if (
    !t ||
    !validAmount(t.amount) ||
    !t.merchant.trim() ||
    t.category === "VAULT_TRANSFER" ||
    t.category === "VAULT_DEPOSIT"
  ) {
    if (automatic) return;
    throw Error(
      "No clear transaction found. Include amount and credited or debited.",
    );
  }
  if (await db.getFirstAsync("SELECT id FROM transactions WHERE id=?", id))
    return;
  const { config, rows, weights, balance } = await read(db);
  const target =
    typeof text !== "string" &&
    text.account === "B" &&
    config.account_mode === "TWO_ACCOUNT"
      ? "B"
      : "A";
  const utr = typeof text === "string" ? null : text.utr;
  if (
    utr &&
    (await db.getFirstAsync("SELECT id FROM transactions WHERE utr=?", utr))
  )
    throw Error("This UTR is already in your ledger.");
  if (t.type === "DEBIT" && t.amount > balance[target])
    throw Error(
      target === "A"
        ? "Insufficient spendable balance"
        : "Insufficient Vault balance",
    );
  if (!config.onboarding_complete) throw Error("Complete account setup first.");
  if (
    automatic &&
    (!config.account_suffix || !t.account?.endsWith(config.account_suffix))
  )
    return;
  if (
    automatic &&
    t.type === "CREDIT" &&
    (await db.getFirstAsync(
      "SELECT id FROM transfer_queue WHERE kind='DRIP' AND final_lock=? AND (launched=1 OR id IN (SELECT queueId FROM pending_payment WHERE flowType='DRIP') OR id IN (SELECT substr(id,1,length(id)-2) FROM transactions WHERE source='payment' AND abs(timestamp-?)<300000))",
      t.amount,
      at,
    ))
  )
    return;
  await record(
    db,
    id,
    target,
    t.type,
    t.amount,
    t.merchant,
    t.category,
    at,
    automatic ? "alert" : "manual",
  );
  if (utr)
    await db.runAsync("UPDATE transactions SET utr=? WHERE id=?", utr, id);
  if (target === "A" && t.type === "CREDIT") {
    await queueCredit(db, id, t.amount, online, { rows, weights, config });
    return t.amount;
  }
}
export async function queueCredit(
  db: DB,
  id: string,
  amount: number,
  online: boolean,
  { rows, weights, config }: Pick<Data, "rows" | "weights" | "config">,
) {
  const p = predictSavingsSplit(
    amount,
    rows,
    weights,
    Date.now(),
    config.monthly_essentials,
  );
  await enqueue(
    db,
    id,
    "LOCK",
    p.lockInBankB,
    config.bankB_upi_id,
    online,
    amount,
    p.reasoningBullets.join("\n"),
    p.confidenceScore,
  );
}
export async function sync(db: DB, online: boolean, now = Date.now()) {
  const { config: c, queue } = await read(db);
  if (c.onboarding_complete && c.drip_amount && now >= c.next_drip) {
    if (!queue.some((q) => q.kind === "DRIP"))
      await enqueue(
        db,
        uid(),
        "DRIP",
        c.drip_amount,
        c.account_mode === "SINGLE_ACCOUNT" ? "" : c.bankA_upi_id,
        online,
      );
    await db.runAsync(
      "UPDATE user_config SET next_drip=?",
      nextRelease(c.drip_mode, now),
    );
  }
  await db.runAsync(
    "UPDATE transfer_queue SET status=? WHERE launched=0 AND status IN ('QUEUED_OFFLINE','AWAITING_UPI')",
    online ? "AWAITING_UPI" : "QUEUED_OFFLINE",
  );
}
export async function prepare(
  db: DB,
  id: string,
  n: number,
  merchant?: { payee: string; kind: "ESSENTIAL" | "IMPULSE" },
  launch = true,
) {
  if (merchant) await enqueue(db, id, merchant.kind, n, merchant.payee, true);
  const { balance, queue, weights, config } = await read(db);
  const q = queue.find((x) => x.id === id);
  const virtual =
    config.account_mode === "SINGLE_ACCOUNT" &&
    (q?.kind === "LOCK" || q?.kind === "DRIP");
  if (
    !q ||
    queue.some((x) => x.launched) ||
    !validAmount(n) ||
    n > q.credit_amount ||
    n > (q.kind === "LOCK" ? balance.A : balance.B) ||
    (virtual ? launch : !validUpi(q.payee))
  )
    throw Error("Check balance, amount and pending payments.");
  const previous = q.trained ? q.final_lock : q.recommended_lock;
  if (q.kind === "LOCK" && n !== previous) {
    const w = trainFromUserFeedback(q.credit_amount, previous, n, weights);
    await db.runAsync(
      "UPDATE ml_weights SET base_save_ratio=?,safety_buffer_multiplier=?,samples_learned=?",
      w.base_save_ratio,
      w.safety_buffer_multiplier,
      w.samples_learned,
    );
  }
  if (q.kind === "LOCK" && !q.trained && n === previous)
    await db.runAsync(
      "UPDATE ml_weights SET samples_learned=samples_learned+1",
    );
  await db.runAsync(
    "UPDATE transfer_queue SET final_lock=?,launched=?,trained=1 WHERE id=?",
    n,
    +launch,
    id,
  );
}
// Called inside one treasury transaction. Paired postings preserve the bank total.
export async function moveVirtual(db: DB, amount: number, queueId?: string) {
  const { config, balance, pending, queue } = await read(db);
  if (
    config.account_mode !== "SINGLE_ACCOUNT" ||
    !config.onboarding_complete ||
    pending ||
    queue.some((q) => q.launched)
  )
    throw Error("Check account mode and any pending payments.");
  const item = queue.find((q) => q.id === queueId);
  const release = item?.kind === "DRIP";
  if (
    queueId !== undefined &&
    (!item ||
      (!release && item.kind !== "LOCK") ||
      (release && amount !== item.final_lock))
  )
    throw Error("This split or release is no longer available.");
  if (!validAmount(amount) || amount > (release ? balance.B : balance.A))
    throw Error("Check the amount and available balance.");
  if (item) {
    await prepare(db, item.id, amount, undefined, false);
    await db.runAsync(
      "UPDATE transfer_queue SET status='COMPLETED' WHERE id=?",
      item.id,
    );
  }
  const id = item?.id ?? uid(),
    now = Date.now(),
    name = release ? "Virtual Drip" : "Virtual Lock";
  await record(
    db,
    id + "out",
    release ? "B" : "A",
    "DEBIT",
    amount,
    name,
    "VAULT_TRANSFER",
    now,
    "virtual",
  );
  await record(
    db,
    id + "in",
    release ? "A" : "B",
    "CREDIT",
    amount,
    name,
    "VAULT_TRANSFER",
    now,
    "virtual",
  );
}
export async function resolveItem(
  db: DB,
  id: string,
  paid: boolean,
  retry = false,
) {
  const state = await read(db);
  const q = state.queue.find((x) => x.id === id);
  if (!q || (paid && !q.launched)) throw Error("Payment no longer active.");
  if (q.kind === "MANUAL") {
    // Called inside a single treasury transaction. Only the Bank B credit is
    // shown in the ledger, so apply the matching Bank A debit explicitly.
    if (paid) {
      if (
        !validAmount(q.final_lock) ||
        q.final_lock > state.balance.A ||
        q.payee !== state.config.bankB_upi_id
      )
        throw Error(
          "Check Bank A funds and the Vault destination before confirming.",
        );
      const paise = Math.round(q.final_lock * 100);
      await db.runAsync(
        "UPDATE balances SET paise=paise-? WHERE account='A'",
        paise,
      );
      if (q.reason)
        await record(
          db,
          id,
          "B",
          "CREDIT",
          q.final_lock,
          q.reason,
          "VAULT_TRANSFER",
          Date.now(),
          "payment",
        );
      else
        await db.runAsync(
          "UPDATE balances SET paise=paise+? WHERE account='B'",
          paise,
        );
    }
    await db.runAsync("DELETE FROM transfer_queue WHERE id=?", id);
    return;
  }
  const internal = q.kind === "LOCK" || q.kind === "DRIP";
  if (!paid && !retry && q.kind === "LOCK" && !q.launched) {
    const w = trainFromUserFeedback(
      q.credit_amount,
      q.trained ? q.final_lock : q.recommended_lock,
      0,
      (await read(db)).weights,
    );
    await db.runAsync(
      "UPDATE ml_weights SET base_save_ratio=?,safety_buffer_multiplier=?,samples_learned=?",
      w.base_save_ratio,
      w.safety_buffer_multiplier,
      w.samples_learned,
    );
  }
  if (
    paid &&
    q.final_lock > (q.kind === "LOCK" ? state.balance.A : state.balance.B)
  )
    throw Error(
      "Insufficient account balance. Check the payment before confirming.",
    );
  if (paid) {
    const from = q.kind === "LOCK" ? "A" : "B",
      to = from === "A" ? "B" : "A",
      now = Date.now();
    const name = internal
      ? from === "A"
        ? "Vault deposit"
        : "Drip release"
      : q.payee;
    await record(
      db,
      id + "out",
      from,
      "DEBIT",
      q.final_lock,
      name,
      internal ? "VAULT_TRANSFER" : (q.kind as Tx["category"]),
      now,
      "payment",
    );
    if (internal)
      await record(
        db,
        id + "in",
        to,
        "CREDIT",
        q.final_lock,
        name,
        "VAULT_TRANSFER",
        now,
        "payment",
      );
  }
  await db.runAsync(
    "UPDATE transfer_queue SET status=?,launched=0 WHERE id=?",
    paid ? "COMPLETED" : retry && internal ? "AWAITING_UPI" : "DISMISSED",
    id,
  );
}
// The treasury wraps each operation in a SQLite transaction. Retrying switches
// the destination app only. Feedback and accounting happen on confirmation.
export async function stagePayment(db: DB, p: PendingPayment) {
  const { config: c, queue, pending, balance } = await read(db);
  if (c.account_mode === "SINGLE_ACCOUNT" && p.flowType !== "VAULT_SPEND")
    throw Error("Virtual transfers stay inside Kosh.");
  if (!c.onboarding_complete || queue.some((q) => q.launched) || !p.id)
    throw Error("Review your pending payment first.");
  if (
    !apps.some((a) => a.name === p.selectedApp) &&
    p.selectedApp !== "Any UPI App" &&
    p.selectedApp !== "Manual"
  )
    throw Error("Select a UPI app.");
  paymentQuery(p);
  if (pending) {
    if (
      pending.id !== p.id ||
      pending.amount !== p.amount ||
      pending.payeeUpiId !== p.payeeUpiId ||
      pending.flowType !== p.flowType
    )
      throw Error("A different payment is pending.");
    await db.runAsync(
      "UPDATE pending_payment SET selectedApp=?",
      p.selectedApp,
    );
  } else {
    const drip = p.flowType === "DRIP",
      spend = p.flowType === "VAULT_SPEND";
    if (p.amount > (drip || spend ? balance.B : balance.A))
      throw Error("Insufficient account balance.");
    if (spend) {
      if (!categories.some((x) => x === p.category))
        throw Error("Select a spend category.");
    } else if (p.payeeUpiId !== (drip ? c.bankA_upi_id : c.bankB_upi_id))
      throw Error("Check the destination account.");
    if (drip || p.flowType === "CREDIT_LOCK") {
      const q = queue.find((x) => x.id === p.queueId);
      if (
        !q ||
        q.kind !== (drip ? "DRIP" : "LOCK") ||
        q.payee !== p.payeeUpiId ||
        p.amount > q.credit_amount
      )
        throw Error("Transfer is no longer available.");
    }
    await db.runAsync(
      "INSERT INTO pending_payment(singleton,id,flowType,amount,payeeName,payeeUpiId,category,selectedApp,createdAt,rawQr,queueId,note) VALUES(1,?,?,?,?,?,?,?,?,?,?,?)",
      p.id,
      p.flowType,
      p.amount,
      p.payeeName,
      p.payeeUpiId,
      p.category,
      p.selectedApp,
      p.createdAt,
      p.rawQr ?? null,
      p.queueId ?? null,
      p.note ?? null,
    );
  }
  if (p.selectedApp !== "Manual")
    await db.runAsync("UPDATE user_config SET last_upi_app=?", p.selectedApp);
}
export async function finishPayment(
  db: DB,
  id: string,
  paid: boolean,
  reference = "",
) {
  const { pending: p, balance } = await read(db);
  if (!p || p.id !== id) throw Error("Payment no longer pending.");
  if (paid) {
    const utr = reference.trim() || null;
    if (utr && !/^\d{12}$/.test(utr))
      throw Error("Enter exactly 12 digits or leave the UTR blank.");
    if (
      utr &&
      (await db.getFirstAsync("SELECT id FROM transactions WHERE utr=?", utr))
    )
      throw Error("This UTR is already in your ledger.");
    let rowId = id;
    if (p.flowType === "VAULT_SPEND") {
      const index = categories.findIndex((x) => x === p.category);
      if (index < 0 || p.amount > balance.B)
        throw Error("Check Vault balance and category.");
      await record(
        db,
        id,
        "B",
        "DEBIT",
        p.amount,
        p.payeeName || p.payeeUpiId,
        index < 3 ? "ESSENTIAL" : "IMPULSE",
        Date.now(),
        "payment",
      );
    } else if (p.flowType === "VAULT_TRANSFER") {
      await beginFunding(db, id, p.amount, p.payeeUpiId, p.note || "", true);
      await resolveItem(db, id, true);
    } else {
      if (!p.queueId) throw Error("Missing transfer.");
      await prepare(db, p.queueId, p.amount);
      await resolveItem(db, p.queueId, true);
      rowId = p.queueId + "in";
      await db.runAsync(
        "UPDATE transactions SET upi_app=? WHERE id=?",
        p.selectedApp,
        p.queueId + "out",
      );
    }
    const result = await db.runAsync(
      "UPDATE transactions SET upi_app=?,utr=?,spend_category=? WHERE id=?",
      p.selectedApp,
      utr,
      p.flowType === "VAULT_SPEND" ? p.category : null,
      rowId,
    );
    if (result.changes !== 1) throw Error("Could not record payment.");
  }
  await db.runAsync("DELETE FROM pending_payment WHERE id=?", id);
}
export async function wipe(db: DB) {
  await db.withTransactionAsync(() =>
    db.execAsync(
      "DROP TABLE IF EXISTS pending_payment;DROP TABLE IF EXISTS transactions;DROP TABLE IF EXISTS balances;DROP TABLE IF EXISTS user_config;DROP TABLE IF EXISTS transfer_queue;DROP TABLE IF EXISTS ml_weights;",
    ),
  );
}
export async function exportLedger(db: DB) {
  const { config, balance, rows, weights } = await read(db);
  const transfers = await db.getAllAsync<Item>(
    "SELECT * FROM transfer_queue ORDER BY created_at",
  );
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      currency: "INR",
      account_mode: config.account_mode,
      accounts: { A: config.bankA_label, B: config.bankB_label },
      balance,
      transactions: rows,
      transfers,
      weights,
    },
    null,
    2,
  );
}
