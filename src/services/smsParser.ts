import { Category, validAmount } from "../types";
export const unsafeAlert =
  /\b(?:otp|one[ -]?time[ -]?(?:password|code|pin)|verification code|cvv|do not share|login code|never share|cashback offer|win up to|pre.approved|discount offer)\b/i;
export function classifySpend(merchant: string): Category {
  return /zomato|swiggy|shopping|amazon|myntra|blinkit|zepto|flipkart/i.test(
    merchant,
  )
    ? "IMPULSE"
    : /rent|broadband|subscription|electricity|netflix/i.test(merchant)
      ? "RECURRING_BILL"
      : "ESSENTIAL";
}
export function parseBankSms(text: string) {
  const s = text.replace(/\s+/g, " ").trim();
  if (
    unsafeAlert.test(s) ||
    /\b(otp|failed|declined|unsuccessful|pending|will be|requested|due on|credit limit|reversed)\b/i.test(
      s,
    )
  )
    return null;
  const dir =
    /\b(credited|received|deposited|debited|spent|withdrawn|paid|sent|transferred to)\b/i.exec(
      s,
    );
  const match =
    /(?:₹|rs\.?|inr)\s*((?:\d{1,3}(?:,\d{2})*,\d{3}|\d+)(?:\.\d{1,2})?)(?!\d|,\d|\.\d)/i.exec(
      s,
    );
  if (!dir || !match || /\b(?:bal|balance)\b/i.test(s.slice(0, match.index)))
    return null;
  const amount = Number(match[1].replace(/,/g, ""));
  if (!validAmount(amount)) return null;
  const type = /credited|received|deposited/i.test(dir[1])
    ? ("CREDIT" as const)
    : ("DEBIT" as const);
  const bank = s.match(
    /\b(HDFC|ICICI|SBI|Axis|Kotak|PNB|YES|IDFC FIRST|BOB|Canara)\b/i,
  )?.[1];
  const account = s.match(
    /(?:a\/?c|account|card)\s*(?:no\.?|ending(?: in)?)?\s*[:\-]?\s*[x*]*(\d{3,})/i,
  )?.[1];
  const merchant =
    s
      .match(
        type === "CREDIT"
          ? /\bfrom\s+(?!a\/?c\b)([\w@.-]+(?: [\w.-]+){0,3})/i
          : /\b(?:to|at|towards)\s+(?!a\/?c\b|rs\b|inr\b)([\w@.-]+(?: [\w.-]+){0,3})/i,
      )?.[1]
      .split(/\s+(?:on|via|ref|upi|avl|bal|for|txn|using)\b/i)[0]
      .replace(/\.$/, "") ||
    bank ||
    "Bank alert";
  const category = classifySpend(merchant);
  return { type, amount, merchant, bank, account, category };
}
