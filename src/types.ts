export type Category =
  | "ESSENTIAL"
  | "RECURRING_BILL"
  | "IMPULSE"
  | "VAULT_TRANSFER"
  | "VAULT_DEPOSIT";
export const vaultDepositLabel = "Direct Vault Deposit";
export type Tx = {
  id: string;
  type: "CREDIT" | "DEBIT";
  amount: number;
  merchant: string;
  category: Category;
  timestamp: number;
  is_recurring: number;
  account: "A" | "B";
  source: string;
  affects_balance?: number;
  fingerprint?: string | null;
  upi_app?: string | null;
  utr?: string | null;
  spend_category?: string | null;
};
export type Config = {
  account_mode: "TWO_ACCOUNT" | "SINGLE_ACCOUNT";
  last_upi_app?: string | null;
  monthly_essentials: number;
  bankA_label: string;
  bankA_upi_id: string;
  bankB_label: string;
  bankB_upi_id: string;
  drip_mode: "DAILY" | "WEEKLY";
  drip_amount: number;
  onboarding_complete: number;
  next_drip: number;
  alerts_package: string;
  account_suffix: string;
  bankA_last4: string;
  bankB_last4: string;
  auto_sms_enabled: number;
  auto_notif_enabled: number;
  last_auto_event_at: string | null;
  last_auto_label: string | null;
};
export type Weights = {
  base_save_ratio: number;
  burn_sensitivity: number;
  safety_buffer_multiplier: number;
  samples_learned: number;
};
export type Item = {
  id: string;
  credit_amount: number;
  recommended_lock: number;
  final_lock: number;
  status: "QUEUED_OFFLINE" | "AWAITING_UPI" | "COMPLETED" | "DISMISSED";
  created_at: number;
  kind: "MANUAL" | "LOCK" | "DRIP" | "ESSENTIAL" | "IMPULSE";
  payee: string;
  launched: number;
  reason: string;
  confidence: number;
  trained: number;
};
export const money = (n: number) => Math.round(n * 100) / 100;
export type SyncCategory = "IMPULSE" | "ESSENTIAL";
export const balanceDifference = (actual: number, tracked: number) =>
  (Math.round(actual * 100) - Math.round(tracked * 100)) / 100;
export const rupees = (n: number) =>
  "₹" + n.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const validAmount = (n: number) =>
  Number.isFinite(n) && n > 0 && n <= 99999999 && money(n) === n;
export const amountOf = (s: string) =>
  /^\d+(\.\d{1,2})?$/.test(s.trim()) ? Number(s) : 0;
export const validUpi = (s: string) =>
  /^[a-z0-9][a-z0-9._-]{1,254}@[a-z][a-z0-9.-]{1,63}$/i.test(s);
export function nextRelease(mode: Config["drip_mode"], now = Date.now()) {
  const d = new Date(now);
  d.setHours(8, 0, 0, 0);
  if (+d <= now) d.setDate(d.getDate() + 1);
  if (mode === "WEEKLY") d.setDate(d.getDate() + ((8 - d.getDay()) % 7));
  return +d;
}
export function balances(rows: Tx[]) {
  const b = { A: 0, B: 0 };
  for (const t of rows)
    if (t.affects_balance !== 0)
      b[t.account] +=
        Math.round(t.amount * 100) * (t.type === "CREDIT" ? 1 : -1);
  return { A: b.A / 100, B: b.B / 100 };
}
export type Entry = Pick<Tx, "type" | "amount" | "merchant" | "category"> &
  Partial<Pick<Tx, "account" | "utr">>;
export const vaultFraction = ({ A, B }: { A: number; B: number }) =>
  A + B > 0 ? Math.max(0, Math.min(1, B / (A + B))) : 0;
export const optionalAmount = (input: string) =>
  !input.trim() || /^0(?:\.0{1,2})?$/.test(input.trim())
    ? 0
    : amountOf(input) || NaN;
