import Papa from "papaparse";
import type { SQLiteDatabase } from "expo-sqlite";
import { read, queueCredit, uid, Data } from "../db/database";
import { Config, Tx, validAmount } from "../types";
import { classifySpend, parseBankSms, unsafeAlert } from "./smsParser";

export type RawAlertEvent = {
  id: string;
  text: string;
  at: number;
  source: "AUTO_SMS" | "AUTO_NOTIF";
  sender?: string;
};
export type Candidate = Pick<
  Tx,
  | "type"
  | "category"
  | "merchant"
  | "amount"
  | "timestamp"
  | "account"
  | "utr"
  | "fingerprint"
> & {
  source: RawAlertEvent["source"] | "IMPORT_SMS" | "IMPORT_CSV";
  id: string;
};
const bankPattern =
  /\b(hdfc|sbi|axis|icici|kotak|pnb|canara|bob|idfc|yes|indusind|iob|federal)(?:bank|bnk)?\b/i;
export function route(c: Config, text: string, account?: string): "A" | "B" {
  if (c.account_mode === "SINGLE_ACCOUNT") return "A";
  const suffix = (
    account || text.match(/(?:x{2,}|\*{2,})(\d{4})\b/i)?.[1]
  )?.slice(-4);
  if (suffix && suffix === c.bankA_last4) return "A";
  if (suffix && suffix === c.bankB_last4) return "B";
  const bank = bankPattern.exec(text)?.[1]?.toLowerCase();
  return bank &&
    bankPattern.exec(c.bankB_label)?.[1]?.toLowerCase() === bank &&
    bankPattern.exec(c.bankA_label)?.[1]?.toLowerCase() !== bank
    ? "B"
    : "A";
}
export function reference(text: string) {
  return (
    /\b(?:utr|rrn|upi(?:\s*(?:ref(?:erence)?|txn))?|ref(?:erence)?|txn)\s*(?:no\.?|id|number)?[\s:/#.-]*(\d{12})\b/i.exec(
      text,
    )?.[1] ?? null
  );
}
function dateIn(s: string) {
  const m =
    /\b(\d{1,4})[-/. ](\d{1,2}|[a-z]{3})[-/. ](\d{2,4})(?:[T ,]+(?:at )?(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?\b/i.exec(
      s,
    );
  if (!m) return;
  const yearFirst = m[1].length === 4;
  const day = Number(yearFirst ? m[3] : m[1]),
    year = Number(yearFirst ? m[1] : m[3]);
  const month = /^\d/.test(m[2])
    ? Number(m[2]) - 1
    : "jan feb mar apr may jun jul aug sep oct nov dec"
        .split(" ")
        .indexOf(m[2].toLowerCase());
  const hour = Number(m[4] || 0);
  const d = new Date(
    year < 100 ? 2000 + year : year,
    month,
    day,
    m[7] ? (hour % 12) + (/^pm$/i.test(m[7]) ? 12 : 0) : hour,
    Number(m[5] || 0),
    Number(m[6] || 0),
  );
  if (d.getDate() === day && d.getMonth() === month && d.getFullYear() >= 1990)
    return d.getTime();
}
function signature(text: string) {
  // Stable re-paste identity for alerts without a bank timestamp. Never store the SMS body.
  let h = 2166136261;
  for (const ch of text.toLowerCase().replace(/\s+/g, " ").trim())
    h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(36);
}
export function parseAlert(
  c: Config,
  text: string,
  event?: RawAlertEvent,
): Candidate | null {
  const parsed = parseBankSms(text);
  if (!parsed) return null;
  const { type, merchant, category, amount, account } = parsed;
  return {
    id: event?.id ?? uid(),
    type,
    merchant,
    category,
    amount,
    account: route(c, text + " " + (event?.sender || ""), account),
    timestamp: event?.at ?? dateIn(text) ?? Date.now(),
    source: event?.source ?? "IMPORT_SMS",
    utr: reference(text),
    fingerprint: signature(text),
  };
}
const normalize = (s: string) => s.replace(/[^a-z0-9]/gi, "").toLowerCase();
export function parseStatement(c: Config, text: string) {
  const result = Papa.parse<string[]>(text.replace(/^\uFEFF/, ""), {
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", "\t", ";", "|"],
  });
  if (result.errors.length)
    throw Error("Check the CSV separator and quoted fields.");
  const rows = result.data;
  const start = rows.findIndex(
    (r) =>
      r.some((x) =>
        /^(date|txndate|transactiondate|valuedate|postingdate)/.test(
          normalize(x),
        ),
      ) && r.some((x) => /^(debit|withdraw|credit|deposit)/.test(normalize(x))),
  );
  if (start < 0)
    throw Error("Include Date, Description and Debit or Credit columns.");
  const headers = rows[start].map(normalize);
  const col = (pattern: RegExp) => headers.findIndex((x) => pattern.test(x));
  const date = col(/^(date|txndate|transactiondate|postingdate|valuedate)/),
    note = col(
      /^(description|narration|merchant|particulars|remarks|transactiondetails|details)/,
    ),
    debit = col(/^(debit|withdraw)/),
    credit = col(/^(credit|deposit)/),
    acc = col(/^(account|acno|bank)/),
    ref = col(/^(utr|reference|refno|rrn|upiref|chqref)/);
  if (note < 0)
    throw Error("Include a Narration, Merchant or Description column.");
  const amount = (s = "") => {
    const v = s
      .trim()
      .replace(/^(?:₹|rs\.?|inr)\s*/i, "")
      .replace(/,/g, "")
      .replace(/\s*(dr|cr)$/i, "");
    return !v || v === "-"
      ? 0
      : /^-?\d+(\.\d{1,2})?$/.test(v)
        ? Math.abs(Number(v))
        : NaN;
  };
  const items: Candidate[] = [];
  let skipped = 0;
  for (const row of rows.slice(start + 1)) {
    const timestamp = dateIn(row[date] || ""),
      merchant = row[note]?.trim(),
      out = amount(row[debit]),
      incoming = amount(row[credit]);
    if (
      !timestamp ||
      !merchant ||
      unsafeAlert.test(merchant) ||
      !Number.isFinite(out + incoming) ||
      !!out === !!incoming ||
      !validAmount(out || incoming)
    ) {
      skipped++;
      continue;
    }
    const account = row[acc]?.trim() || "";
    items.push({
      id: uid(),
      merchant,
      category: classifySpend(merchant),
      timestamp,
      type: out ? "DEBIT" : "CREDIT",
      amount: out || incoming,
      account: route(c, account || merchant, account.replace(/\D/g, "")),
      source: "IMPORT_CSV",
      utr: reference("UTR " + (row[ref] || "") + " " + merchant),
      fingerprint: signature(merchant + " " + timestamp),
    });
  }
  return { items, skipped };
}
export function duplicates(
  items: Candidate[],
  state: Pick<Data, "rows" | "pending" | "config" | "queue">,
) {
  const seen = new Map<string, (Tx | Candidate)[]>(),
    refs = new Set<string>(),
    ids = new Set<string>(),
    confirmed = new Map<number, number[]>();
  const key = (r: Tx | Candidate) => [r.type, r.amount, r.account].join(":");
  function add(t: Tx | Candidate) {
    ids.add(t.id);
    if (t.utr) refs.add(t.utr);
    if (t.source === "opening" || t.source === "virtual") return;
    const k = key(t);
    if (!seen.has(k)) seen.set(k, []);
    seen.get(k)!.push(t);
    if (
      t.source === "payment" &&
      (t.category === "VAULT_TRANSFER" || t.account === "B")
    ) {
      if (!confirmed.has(t.amount)) confirmed.set(t.amount, []);
      confirmed.get(t.amount)!.push(t.timestamp);
    }
  }
  state.rows.forEach(add);
  return items.map((t) => {
    const near = (at: number) => Math.abs(at - t.timestamp) <= 120000;
    if (ids.has(t.id) || (t.utr && refs.has(t.utr))) return "Duplicate";
    if (
      state.pending?.amount === t.amount ||
      state.queue.some((q) => q.launched && q.final_lock === t.amount)
    )
      return "Pending payment";
    const auto = t.source.startsWith("AUTO");
    if (
      (t.type === "DEBIT" && confirmed.get(t.amount)?.some(near)) ||
      seen
        .get(key(t))
        ?.some(
          (r) =>
            (auto && near(r.timestamp)) ||
            (!auto &&
              ((!!t.fingerprint && t.fingerprint === r.fingerprint) ||
                (r.timestamp === t.timestamp &&
                  r.merchant.toLowerCase() === t.merchant.toLowerCase()) ||
                (t.source === "IMPORT_SMS" &&
                  near(r.timestamp) &&
                  r.source !== "IMPORT_SMS"))),
        )
    )
      return "Duplicate";
    add(t);
    return "";
  });
}
// Caller owns a single SQLite transaction. Re-check against current rows at commit.
export async function postBatch(
  db: SQLiteDatabase,
  items: Candidate[],
  adjust: boolean,
  online: boolean,
  state?: Data,
) {
  const data = state ?? (await read(db)),
    flags = duplicates(items, data);
  let count = 0;
  if (!data.config.onboarding_complete)
    throw Error("Finish setup before importing.");
  for (const [i, t] of items.entries()) {
    if (flags[i]) continue;
    const auto = t.source.startsWith("AUTO");
    if (
      !validAmount(t.amount) ||
      !Number.isFinite(t.timestamp) ||
      !t.merchant.trim() ||
      unsafeAlert.test(t.merchant) ||
      !["ESSENTIAL", "RECURRING_BILL", "IMPULSE"].includes(t.category)
    )
      throw Error("Review the selected rows.");
    if (t.account === "B" && data.config.account_mode === "SINGLE_ACCOUNT")
      throw Error("Account mode changed. Preview the import again.");
    await db.runAsync(
      "INSERT INTO transactions(id,type,amount,merchant,category,timestamp,is_recurring,account,source,utr,fingerprint,affects_balance) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
      t.id,
      t.type,
      t.amount,
      t.merchant,
      t.category,
      t.timestamp,
      Number(t.category === "RECURRING_BILL"),
      t.account,
      t.source,
      t.utr ?? null,
      t.fingerprint ?? null,
      Number(auto || adjust),
    );
    if (auto) {
      if (t.account === "A" && t.type === "CREDIT")
        await queueCredit(db, t.id, t.amount, online, data);
      await db.runAsync(
        "UPDATE user_config SET last_auto_event_at=?,last_auto_label=? WHERE last_auto_event_at IS NULL OR last_auto_event_at<=?",
        new Date(t.timestamp).toISOString(),
        (t.source === "AUTO_SMS" ? "SMS" : "Notification") +
          " · " +
          t.type +
          " · " +
          t.account,
        new Date(t.timestamp).toISOString(),
      );
    }
    count++;
  }
  return { count, flags };
}
export async function ingestAlerts(
  db: SQLiteDatabase,
  events: RawAlertEvent[],
  online: boolean,
) {
  const state = await read(db),
    c = state.config;
  const items: Candidate[] = [],
    ack: string[] = [];
  for (const e of events.sort((a, b) => a.at - b.at)) {
    const t = (
      e.source === "AUTO_SMS" ? c.auto_sms_enabled : c.auto_notif_enabled
    )
      ? parseAlert(c, e.text, e)
      : null;
    if (t) items.push(t);
    else ack.push(e.id);
  }
  const { count, flags } = await postBatch(db, items, true, online, state);
  items.forEach((t, i) => {
    if (flags[i] !== "Pending payment") ack.push(t.id);
  });
  return { count, ack };
}
