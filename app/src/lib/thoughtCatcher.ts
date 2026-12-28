import AsyncStorage from "@react-native-async-storage/async-storage";
import { localIsoDate } from "./format";
import type { Kind, Tx } from "./engine";

export interface ParsedThought {
  kind: Kind;
  name: string;
  merchant?: string;
  amount: string;
  extra: string;
  currency?: string;
  date?: string;
  tags?: string[];
  accountIdHint?: string;
  goalNameHint?: string;
  confidence: "high" | "partial";
  uncertaintyReasons: string[];
}

export interface QuickAddDraft {
  thought: string;
  kind: string;
  name: string;
  amount: string;
  currentValue: string;
  extra: string;
  priority: string;
  currency: string;
}

const DRAFT_KEY = "finsight.quickadd.draft.v1";

const CATEGORY_KEYWORDS: Array<[string, string[]]> = [
  ["Food & Dining", ["coffee", "cafe", "tea", "chai", "lunch", "dinner", "breakfast", "snack", "food", "swiggy", "zomato", "restaurant", "pizza", "burger", "biryani", "groceries", "grocery", "starbucks", "meal"]],
  ["Transport", ["uber", "ola", "rapido", "auto", "cab", "taxi", "metro", "bus", "train", "flight", "fuel", "petrol", "diesel", "parking", "toll", "commute"]],
  ["Shopping", ["amazon", "flipkart", "myntra", "shopping", "mall", "clothes", "shoes", "electronics", "order", "store"]],
  ["Bills", ["bill", "electricity", "water", "gas", "internet", "wifi", "broadband", "mobile", "recharge", "rent", "maintenance", "emi", "insurance"]],
  ["Health", ["pharmacy", "medicine", "doctor", "hospital", "clinic", "gym", "fitness", "health", "medical", "dentist"]],
  ["Entertainment", ["movie", "cinema", "netflix", "spotify", "prime", "youtube", "game", "concert", "entertainment", "hotstar"]],
  ["Salary", ["salary", "payroll", "paycheck", "stipend", "bonus"]],
  ["Side income", ["freelance", "client", "consulting", "dividend", "refund", "cashback", "interest", "gift"]],
];

const CURRENCY_SYMBOLS: Record<string, string> = {
  "₹": "INR",
  "$": "USD",
  "€": "EUR",
  "£": "GBP",
};

/**
 * Parses a natural-language financial thought (e.g., "Coffee 180", "Maya owes me 1.5k",
 * "Netflix bill 649 monthly") into structured Quick Add fields.
 */
export function parseUserThought(
  raw: string,
  accounts: Array<{ id: string; name: string; institutionName?: string | null; accountMask?: string | null }> = [],
): ParsedThought | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let working = trimmed;
  let detectedCurrency: string | undefined;

  // Detect leading/inline currency symbol or ISO code
  const isoMatch = working.match(/\b(INR|USD|EUR|GBP|AED|SGD)\b/i);
  if (isoMatch) {
    detectedCurrency = isoMatch[1].toUpperCase();
    working = working.replace(isoMatch[0], " ");
  } else {
    for (const [sym, code] of Object.entries(CURRENCY_SYMBOLS)) {
      if (working.includes(sym)) {
        detectedCurrency = code;
        working = working.split(sym).join(" ");
        break;
      }
    }
  }

  let detectedDate: string | undefined;
  if (/\byesterday\b/i.test(working)) {
    detectedDate = localIsoDate(-1);
    working = working.replace(/\byesterday\b/gi, " ");
  } else if (/\btoday\b/i.test(working)) {
    detectedDate = localIsoDate(0);
    working = working.replace(/\btoday\b/gi, " ");
  }

  const tags: string[] = [];
  working = working.replace(/#([a-zA-Z0-9_-]{2,30})/g, (_, tag) => {
    tags.push(tag.toLowerCase());
    return " ";
  });

  // Match account hint from user's accounts (e.g. "using HDFC account", "from SBI")
  let accountIdHint: string | undefined;
  const lowerRaw = trimmed.toLowerCase();
  for (const acc of accounts) {
    const accName = acc.name.trim().toLowerCase();
    const inst = (acc.institutionName || "").trim().toLowerCase();
    const firstWord = accName.split(/\s+/)[0];
    if (
      (accName && lowerRaw.includes(accName))
      || (inst && inst.length >= 3 && lowerRaw.includes(inst))
      || (firstWord && firstWord.length >= 3 && new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(trimmed))
      || (acc.accountMask && trimmed.includes(acc.accountMask))
    ) {
      accountIdHint = acc.id;
      const escapedAcc = acc.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      working = working.replace(new RegExp(`\\b${escapedAcc}\\b`, "gi"), " ");
      if (firstWord.length >= 3) {
        working = working.replace(new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
      }
      break;
    }
  }

  // Extract amount (supports 1.5k, 1,200.50, 450)
  let amount = "";
  const amountMatch = working.match(/(?:^|\s)(\d[\d,]*(?:\.\d+)?)\s*(k|K)?(?=\s|$)/);
  if (amountMatch) {
    const base = Number(amountMatch[1].replace(/,/g, ""));
    if (Number.isFinite(base) && base > 0) {
      const scaled = amountMatch[2] ? base * 1000 : base;
      amount = String(Math.round(scaled * 100) / 100);
      working = (working.slice(0, amountMatch.index) + " " + working.slice((amountMatch.index || 0) + amountMatch[0].length)).trim();
    }
  }

  const lower = working.toLowerCase();

  // Detect kind & extra
  let kind: Kind = "Expense";
  let extra = "";
  let goalNameHint: string | undefined;

  if (/\b(owes me|owed to me)\b/.test(lower)) {
    kind = "Lending";
    extra = "Owed to me";
  } else if (/\b(i owe|owe|borrowed|lent)\b/.test(lower)) {
    kind = "Lending";
    extra = /\blent\b/.test(lower) ? "Owed to me" : "I owe";
  } else if (/\b(transfer|moved to|sent to self)\b/.test(lower)) {
    kind = "Transfer";
  } else if (/\b(contribute|top ?up|add to goal)\b/.test(lower) && /\bgoal|fund\b/.test(lower)) {
    kind = "Goal contribution";
    goalNameHint = working
      .replace(/\b(contribute|top ?up|add|to|goal|for)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  } else if (/\b(goal|save for|target)\b/.test(lower)) {
    kind = "Goal";
  } else if (/\b(invest|sip|mutual fund|stocks?|gold|fd|etf)\b/.test(lower)) {
    kind = "Investment";
    if (/\bmutual fund|sip\b/.test(lower)) extra = "Mutual fund";
    else if (/\betf\b/.test(lower)) extra = "ETF";
    else if (/\bstocks?\b/.test(lower)) extra = "Stocks";
    else if (/\bgold\b/.test(lower)) extra = "Gold";
    else if (/\bfd\b/.test(lower)) extra = "FD";
  } else if (/\b(weekly|monthly|quarterly|yearly|subscription|rent|bill)\b/.test(lower)) {
    kind = "Bill";
    if (/\bweekly\b/.test(lower)) extra = "Weekly";
    else if (/\bquarterly\b/.test(lower)) extra = "Quarterly";
    else if (/\byearly|annual\b/.test(lower)) extra = "Yearly";
    else extra = "Monthly";
  } else if (/\b(salary|received|earned|freelance|income|refund|cashback|bonus|stipend)\b/.test(lower)) {
    kind = "Income";
  }

  if (kind === "Expense" || kind === "Income") {
    for (const [category, words] of CATEGORY_KEYWORDS) {
      if (words.some((word) => new RegExp(`\\b${word}\\b`, "i").test(lower))) {
        extra = category;
        break;
      }
    }
    if (!extra && kind === "Income") extra = "Salary";
  }

  // Clean filler phrases for a crisp title
  const cleanedName = working
    .replace(/\b(paid for|paid|spent on|spent|bought|received|earned|owes me|owed to me|i owe|owe|borrowed|lent|bill|goal|contribute|save for|invest in|invest|transfer|weekly|monthly|quarterly|yearly|using|via|account|bank|card|for|on|at|to|from)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const finalName = cleanedName
    ? cleanedName.charAt(0).toUpperCase() + cleanedName.slice(1)
    : working.replace(/\s+/g, " ").trim();

  const uncertaintyReasons: string[] = [];
  if (!amount) uncertaintyReasons.push("Amount not detected — please enter it below.");
  if (!finalName) uncertaintyReasons.push("Description or payee missing.");
  if ((kind === "Expense" || kind === "Income") && !extra) {
    uncertaintyReasons.push("Category was not recognized — confirm or pick one.");
  }
  if (kind === "Transfer") {
    uncertaintyReasons.push("Confirm both From and To accounts before saving.");
  }

  return {
    kind,
    name: finalName,
    merchant: finalName,
    amount,
    extra,
    currency: detectedCurrency,
    date: detectedDate,
    tags,
    accountIdHint,
    goalNameHint,
    confidence: uncertaintyReasons.length === 0 ? "high" : "partial",
    uncertaintyReasons,
  };
}

/**
 * Computes up to 4 frequent quick-capture suggestions from recent transaction history.
 */
export function buildFrequentThoughts(transactions: Tx[]): Array<{ label: string; kind: Kind; name: string; amount: string; extra: string }> {
  const counts = new Map<string, { count: number; latest: Tx }>();
  for (const item of transactions.slice(0, 80)) {
    if (item.kind === "transfer" || !item.title) continue;
    const key = `${item.kind}:${item.title.trim().toLowerCase()}`;
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { count: 1, latest: item });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 4)
    .map(({ latest }) => ({
      label: `${latest.title} · ${latest.currency} ${latest.amount}`,
      kind: latest.kind === "income" ? "Income" : "Expense",
      name: latest.title,
      amount: String(latest.amount),
      extra: latest.category || "",
    }));
}

export async function loadQuickAddDraft(): Promise<QuickAddDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as QuickAddDraft) : null;
  } catch {
    return null;
  }
}

export async function saveQuickAddDraft(draft: QuickAddDraft | null): Promise<void> {
  try {
    if (!draft || (!draft.thought.trim() && !draft.name.trim() && !draft.amount.trim())) {
      await AsyncStorage.removeItem(DRAFT_KEY);
      return;
    }
    await AsyncStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage write errors
  }
}
