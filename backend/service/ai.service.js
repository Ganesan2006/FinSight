const db = require("../db");

const CATEGORY_KEYWORDS = [
  ["Food & Dining", ["swiggy", "zomato", "coffee", "cafe", "tea", "chai", "lunch", "dinner", "breakfast", "snack", "food", "restaurant", "pizza", "burger", "biryani", "starbucks", "kfc", "mcdonalds", "domino"]],
  ["Groceries", ["grocery", "groceries", "blinkit", "zepto", "instamart", "bigbasket", "dmart", "supermarket", "milk", "vegetables"]],
  ["Transport", ["uber", "ola", "rapido", "auto", "cab", "taxi", "metro", "bus", "train", "flight", "fuel", "petrol", "diesel", "parking", "toll", "irctc"]],
  ["Shopping", ["amazon", "flipkart", "myntra", "ajio", "shopping", "mall", "clothes", "shoes", "electronics", "nykaa"]],
  ["Bills & Utilities", ["bill", "electricity", "water", "gas", "internet", "wifi", "broadband", "mobile", "recharge", "rent", "maintenance", "jio", "airtel"]],
  ["Healthcare", ["pharmacy", "medicine", "doctor", "hospital", "clinic", "apollo", "medplus", "pharmeasy", "gym", "fitness", "health", "medical"]],
  ["Entertainment", ["movie", "cinema", "pvr", "inox", "netflix", "spotify", "prime", "youtube", "hotstar", "game", "concert"]],
  ["Salary", ["salary", "payroll", "paycheck", "stipend", "bonus"]],
  ["Freelance", ["freelance", "client", "consulting", "invoice"]],
];

function localIsoDate(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function parseNaturalLanguageTransaction(text, accounts = []) {
  const raw = String(text || "").trim();
  if (!raw) return null;

  let working = raw;
  let currency = null;
  const isoMatch = working.match(/\b(INR|USD|EUR|GBP|AED|SGD|CAD|AUD)\b/i);
  if (isoMatch) {
    currency = isoMatch[1].toUpperCase();
    working = working.replace(isoMatch[0], " ");
  } else if (working.includes("₹")) {
    currency = "INR";
    working = working.replace(/₹/g, " ");
  } else if (working.includes("$")) {
    currency = "USD";
    working = working.replace(/\$/g, " ");
  } else if (working.includes("€")) {
    currency = "EUR";
    working = working.replace(/€/g, " ");
  } else if (working.includes("£")) {
    currency = "GBP";
    working = working.replace(/£/g, " ");
  }

  let date = localIsoDate(0);
  if (/\byesterday\b/i.test(working)) {
    date = localIsoDate(-1);
    working = working.replace(/\byesterday\b/gi, " ");
  } else if (/\btoday\b/i.test(working)) {
    working = working.replace(/\btoday\b/gi, " ");
  } else {
    const explicitDate = working.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (explicitDate) {
      date = explicitDate[1];
      working = working.replace(explicitDate[0], " ");
    }
  }

  const tags = [];
  working = working.replace(/#([a-zA-Z0-9_-]{2,30})/g, (_, tag) => {
    tags.push(tag.toLowerCase());
    return " ";
  });

  // Extract amount (supports 1.5k, 1,200.50, 450)
  let amount = 0;
  const amountMatch = working.match(/(?:^|\s)(\d[\d,]*(?:\.\d+)?)\s*(k|K)?(?=\s|$)/);
  if (amountMatch) {
    const base = Number(amountMatch[1].replace(/,/g, ""));
    if (Number.isFinite(base) && base > 0) {
      amount = Math.round((amountMatch[2] ? base * 1000 : base) * 100) / 100;
      working = (working.slice(0, amountMatch.index) + " " + working.slice((amountMatch.index || 0) + amountMatch[0].length)).trim();
    }
  }

  // Match account by name, institution, or last 4 digits
  let matchedAccount = null;
  const lowerFull = raw.toLowerCase();
  for (const acc of accounts) {
    const accName = String(acc.name || "").trim().toLowerCase();
    const inst = String(acc.institution_name || "").trim().toLowerCase();
    const mask = String(acc.account_mask || "").trim();
    const firstWord = accName.split(/\s+/)[0];
    if (
      (accName && lowerFull.includes(accName))
      || (inst && inst.length >= 3 && lowerFull.includes(inst))
      || (firstWord && firstWord.length >= 3 && new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(raw))
      || (mask && mask.length === 4 && raw.includes(mask))
    ) {
      matchedAccount = acc;
      break;
    }
  }
  if (!matchedAccount && accounts.length) {
    matchedAccount = accounts[0];
  }

  const lower = working.toLowerCase();
  let type = "expense";
  if (/\b(received|salary|earned|freelance|income|refund|cashback|bonus|stipend|credited)\b/.test(lower)) {
    type = "income";
  } else if (/\b(transfer|moved to|sent to self)\b/.test(lower)) {
    type = "transfer";
  }

  let category = type === "income" ? "Other Income" : "Other";
  let merchant = "";
  for (const [cat, words] of CATEGORY_KEYWORDS) {
    const hit = words.find((w) => new RegExp(`\\b${w}\\b`, "i").test(lower));
    if (hit) {
      category = cat;
      merchant = hit.charAt(0).toUpperCase() + hit.slice(1);
      break;
    }
  }

  // Strip filler and matched account words to leave a clean merchant/description
  let cleaned = working
    .replace(/\b(spent|paid|bought|received|earned|using|from|via|with|account|bank|card|wallet|on|at|to|for|rs\.?|inr)\b/gi, " ");
  if (matchedAccount) {
    for (const token of [matchedAccount.name, matchedAccount.institution_name, matchedAccount.account_mask].filter(Boolean)) {
      const escaped = String(token).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      cleaned = cleaned.replace(new RegExp(`\\b${escaped}\\b`, "gi"), " ");
      const first = String(token).split(/\s+/)[0];
      if (first.length >= 3) {
        cleaned = cleaned.replace(new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), " ");
      }
    }
  }
  cleaned = cleaned.replace(/\s+/g, " ").trim();
  const description = cleaned
    ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    : merchant || (type === "income" ? "Income" : "Expense");
  if (!merchant) merchant = description;

  return {
    type,
    amount,
    currency: currency || matchedAccount?.currency || "INR",
    merchant: merchant.slice(0, 100),
    description: description.slice(0, 120),
    category,
    accountId: matchedAccount?.id || null,
    accountName: matchedAccount?.name || null,
    date,
    tags,
    confidence: amount > 0 && description ? "high" : "partial",
  };
}

function buildRateResolver(exchangeRates, baseCurrency, todayIso) {
  return (fromCurrency, toCurrency = baseCurrency) => {
    if (!fromCurrency || fromCurrency === toCurrency) return 1;
    const latest = (from, to) => exchangeRates
      .filter((r) => r.from_currency === from && r.to_currency === to && String(r.effective_on).slice(0, 10) <= todayIso)
      .sort((a, b) => String(b.effective_on).localeCompare(String(a.effective_on)))[0]?.rate;
    const direct = Number(latest(fromCurrency, toCurrency));
    if (direct > 0) return direct;
    const inverse = Number(latest(toCurrency, fromCurrency));
    return inverse > 0 ? 1 / inverse : null;
  };
}

async function computeFinancialContext(userId) {
  const [profile, accounts, transactions, bills, dues, investments, goals, exchangeRates] = await Promise.all([
    db.findProfile(userId),
    db.list("accounts", userId),
    db.list("transactions", userId),
    db.list("bills", userId),
    db.list("dues", userId),
    db.list("investments", userId),
    db.list("goals", userId),
    db.list("exchange_rates", userId),
  ]);

  const baseCurrency = profile?.currency || "INR";
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const thisMonthKey = todayIso.slice(0, 7);
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevMonthKey = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
  const rateFor = buildRateResolver(exchangeRates, baseCurrency, todayIso);
  const toBase = (amt, cur) => {
    const r = rateFor(cur || baseCurrency, baseCurrency);
    return r === null ? null : Number(amt || 0) * r;
  };

  // Completed transactions only (pending items excluded from finalized spend/income)
  const completedTx = transactions.filter((t) => (t.status || "completed") === "completed");
  const thisMonthTx = completedTx.filter((t) => String(t.date).slice(0, 7) === thisMonthKey);
  const prevMonthTx = completedTx.filter((t) => String(t.date).slice(0, 7) === prevMonthKey);

  let monthSpent = 0;
  let monthIncome = 0;
  const catSpend = {};
  const merchantSpend = {};
  for (const t of thisMonthTx) {
    const val = toBase(t.amount, t.currency) ?? (t.currency === baseCurrency ? Number(t.amount) : 0);
    if (t.type === "expense") {
      monthSpent += val;
      const cat = t.category || "Other";
      catSpend[cat] = (catSpend[cat] || 0) + val;
      const merch = t.merchant || t.description || cat;
      merchantSpend[merch] = (merchantSpend[merch] || 0) + val;
    } else if (t.type === "income") {
      monthIncome += val;
    }
  }

  let prevMonthSpent = 0;
  const prevCatSpend = {};
  for (const t of prevMonthTx) {
    if (t.type !== "expense") continue;
    const val = toBase(t.amount, t.currency) ?? (t.currency === baseCurrency ? Number(t.amount) : 0);
    prevMonthSpent += val;
    const cat = t.category || "Other";
    prevCatSpend[cat] = (prevCatSpend[cat] || 0) + val;
  }

  const profileIncome = Number(profile?.monthly_income || 0) > 0
    ? (toBase(profile.monthly_income, profile.monthly_income_currency || baseCurrency) ?? 0)
    : 0;
  const effectiveMonthlyIncome = monthIncome > 0 ? monthIncome : profileIncome;
  const monthlySavings = effectiveMonthlyIncome - monthSpent;

  let bankAndCashAssets = 0;
  let creditCardLiabilities = 0;
  for (const acc of accounts) {
    const bal = toBase(acc.balance, acc.currency) ?? (acc.currency === baseCurrency ? Number(acc.balance) : 0);
    if (acc.type === "credit") {
      if (bal < 0) creditCardLiabilities += Math.abs(bal);
      else bankAndCashAssets += bal;
    } else {
      if (bal >= 0) bankAndCashAssets += bal;
      else creditCardLiabilities += Math.abs(bal);
    }
  }

  let investmentValue = 0;
  let investmentCost = 0;
  for (const inv of investments) {
    investmentValue += toBase(inv.current_value, inv.currency) ?? (inv.currency === baseCurrency ? Number(inv.current_value) : 0);
    investmentCost += toBase(inv.invested_amount, inv.currency) ?? (inv.currency === baseCurrency ? Number(inv.invested_amount) : 0);
  }

  let receivables = 0;
  let payables = 0;
  for (const d of dues) {
    const rem = Math.max(0, Number(d.amount) - Number(d.paid_amount || 0));
    const val = toBase(rem, d.currency) ?? (d.currency === baseCurrency ? rem : 0);
    if (d.direction === "owed_to_me") receivables += val;
    else payables += val;
  }

  const totalAssets = bankAndCashAssets + investmentValue + receivables;
  const totalLiabilities = creditCardLiabilities + payables;
  const netWorth = totalAssets - totalLiabilities;

  const upcomingBills = bills
    .filter((b) => String(b.status || "").toLowerCase() !== "paid")
    .sort((a, b) => String(a.next_due_date).localeCompare(String(b.next_due_date)));
  const monthlyBillsCommitment = upcomingBills.reduce((sum, b) => {
    const mult = b.frequency === "weekly" ? 4.33 : b.frequency === "quarterly" ? 1 / 3 : b.frequency === "yearly" ? 1 / 12 : 1;
    const val = toBase(b.amount, b.currency) ?? (b.currency === baseCurrency ? Number(b.amount) : 0);
    return sum + val * mult;
  }, 0);

  const sortedCats = Object.entries(catSpend).sort((a, b) => b[1] - a[1]);
  const sortedMerchants = Object.entries(merchantSpend).sort((a, b) => b[1] - a[1]);

  return {
    profile,
    baseCurrency,
    accounts,
    goals,
    upcomingBills,
    monthSpent,
    prevMonthSpent,
    monthIncome,
    effectiveMonthlyIncome,
    monthlySavings,
    monthlyBillsCommitment,
    sortedCats,
    sortedMerchants,
    catSpend,
    prevCatSpend,
    totalAssets,
    totalLiabilities,
    netWorth,
    bankAndCashAssets,
    investmentValue,
    investmentCost,
    receivables,
    payables,
  };
}

function fmtMoney(amount, currency) {
  return `${currency} ${Math.round(amount).toLocaleString("en-IN")}`;
}

function answerFromMetrics(question, ctx) {
  const q = String(question || "").trim().toLowerCase();
  const c = ctx.baseCurrency;

  if (!q) {
    return {
      intent: "summary",
      answer: `This month you have spent ${fmtMoney(ctx.monthSpent, c)} across ${ctx.sortedCats.length} categories. Your net worth is ${fmtMoney(ctx.netWorth, c)}.`,
      facts: [],
    };
  }

  if (/\b(spend|spent|expense)\b.*\b(month|this month|total)\b|\bhow much did i spend\b/.test(q)) {
    const delta = ctx.prevMonthSpent > 0 ? Math.round(((ctx.monthSpent - ctx.prevMonthSpent) / ctx.prevMonthSpent) * 100) : null;
    const top = ctx.sortedCats[0];
    return {
      intent: "monthly_spending",
      answer: `You have spent ${fmtMoney(ctx.monthSpent, c)} so far this month${delta !== null ? ` (${delta >= 0 ? "+" : ""}${delta}% vs last month's ${fmtMoney(ctx.prevMonthSpent, c)})` : ""}.${top ? ` Your top category is ${top[0]} at ${fmtMoney(top[1], c)}.` : ""}`,
      facts: [
        { label: "Spent this month", value: fmtMoney(ctx.monthSpent, c) },
        { label: "Last month", value: fmtMoney(ctx.prevMonthSpent, c) },
        ...(top ? [{ label: "Top category", value: `${top[0]} (${fmtMoney(top[1], c)})` }] : []),
      ],
    };
  }

  if (/\b(highest|top|biggest|most)\b.*\b(category|categories|spending)\b/.test(q)) {
    if (!ctx.sortedCats.length) {
      return { intent: "top_category", answer: "You have no completed expenses recorded this month yet.", facts: [] };
    }
    const [topCat, topAmt] = ctx.sortedCats[0];
    const share = ctx.monthSpent > 0 ? Math.round((topAmt / ctx.monthSpent) * 100) : 0;
    return {
      intent: "top_category",
      answer: `Your highest spending category this month is ${topCat} at ${fmtMoney(topAmt, c)} (${share}% of your ${fmtMoney(ctx.monthSpent, c)} monthly spend).`,
      facts: ctx.sortedCats.slice(0, 3).map(([name, val]) => ({ label: name, value: fmtMoney(val, c) })),
    };
  }

  if (/\b(increase|increased|higher|why|spike|more)\b.*\b(spend|expense|expenses|cost)\b/.test(q)) {
    const diffs = Object.keys({ ...ctx.catSpend, ...ctx.prevCatSpend }).map((cat) => ({
      cat,
      now: ctx.catSpend[cat] || 0,
      prev: ctx.prevCatSpend[cat] || 0,
      diff: (ctx.catSpend[cat] || 0) - (ctx.prevCatSpend[cat] || 0),
    })).filter((x) => x.diff > 0).sort((a, b) => b.diff - a.diff);
    const totalDiff = ctx.monthSpent - ctx.prevMonthSpent;
    if (totalDiff <= 0 && !diffs.length) {
      return {
        intent: "expense_growth",
        answer: `Your recorded spending (${fmtMoney(ctx.monthSpent, c)}) has not increased compared to last month (${fmtMoney(ctx.prevMonthSpent, c)}).`,
        facts: [{ label: "This month", value: fmtMoney(ctx.monthSpent, c) }, { label: "Last month", value: fmtMoney(ctx.prevMonthSpent, c) }],
      };
    }
    const driver = diffs[0];
    return {
      intent: "expense_growth",
      answer: `${totalDiff > 0 ? `Your total spending is up ${fmtMoney(totalDiff, c)} vs last month.` : "Total spending is lower overall, though some categories grew."}${driver ? ` The biggest increase is in ${driver.cat} (+${fmtMoney(driver.diff, c)}, from ${fmtMoney(driver.prev, c)} to ${fmtMoney(driver.now, c)}).` : ""}`,
      facts: diffs.slice(0, 3).map((d) => ({ label: d.cat, value: `+${fmtMoney(d.diff, c)}` })),
    };
  }

  if (/\b(save next month|can i save|monthly savings|projected savings)\b/.test(q)) {
    const projected = Math.max(0, ctx.effectiveMonthlyIncome - ctx.monthSpent - ctx.monthlyBillsCommitment);
    const rate = ctx.effectiveMonthlyIncome > 0 ? Math.round((projected / ctx.effectiveMonthlyIncome) * 100) : 0;
    return {
      intent: "savings_projection",
      answer: ctx.effectiveMonthlyIncome > 0
        ? `Based on your ${fmtMoney(ctx.effectiveMonthlyIncome, c)} monthly income, ${fmtMoney(ctx.monthSpent, c)} current spending pace, and ${fmtMoney(ctx.monthlyBillsCommitment, c)} recurring bills, you can save about ${fmtMoney(projected, c)} next month (${rate}% savings rate).`
        : "Add your monthly income in Settings or record an income transaction so I can estimate your next month savings.",
      facts: [
        { label: "Monthly income", value: fmtMoney(ctx.effectiveMonthlyIncome, c) },
        { label: "Recurring bills", value: fmtMoney(ctx.monthlyBillsCommitment, c) },
        { label: "Projected surplus", value: fmtMoney(projected, c) },
      ],
    };
  }

  if (/\b(bill|bills|coming|upcoming|due next|subscription)\b/.test(q)) {
    if (!ctx.upcomingBills.length) {
      return { intent: "upcoming_bills", answer: "You have no upcoming unpaid bills scheduled.", facts: [] };
    }
    const next3 = ctx.upcomingBills.slice(0, 3);
    const listText = next3.map((b) => `${b.name} (${b.currency} ${Number(b.amount).toLocaleString("en-IN")} on ${String(b.next_due_date).slice(0, 10)})`).join("; ");
    return {
      intent: "upcoming_bills",
      answer: `Your next upcoming bills are: ${listText}. Total monthly bill commitment is ${fmtMoney(ctx.monthlyBillsCommitment, c)}.`,
      facts: next3.map((b) => ({ label: b.name, value: `${b.currency} ${b.amount} · ${String(b.next_due_date).slice(0, 10)}` })),
    };
  }

  if (/\b(net worth|assets|liabilities|wealth)\b/.test(q)) {
    return {
      intent: "net_worth",
      answer: `Your current Net Worth is ${fmtMoney(ctx.netWorth, c)} (Total Assets ${fmtMoney(ctx.totalAssets, c)} minus Total Liabilities ${fmtMoney(ctx.totalLiabilities, c)}).`,
      facts: [
        { label: "Total Assets", value: fmtMoney(ctx.totalAssets, c) },
        { label: "Total Liabilities", value: fmtMoney(ctx.totalLiabilities, c) },
        { label: "Net Worth", value: fmtMoney(ctx.netWorth, c) },
      ],
    };
  }

  if (/\b(invest|investment|portfolio|return|profit|loss|stock|mutual)\b/.test(q)) {
    const gain = ctx.investmentValue - ctx.investmentCost;
    const pct = ctx.investmentCost > 0 ? ((gain / ctx.investmentCost) * 100).toFixed(1) : "0.0";
    return {
      intent: "portfolio",
      answer: ctx.investmentCost > 0 || ctx.investmentValue > 0
        ? `Your portfolio value is ${fmtMoney(ctx.investmentValue, c)} against ${fmtMoney(ctx.investmentCost, c)} invested (${gain >= 0 ? "+" : "−"}${fmtMoney(Math.abs(gain), c)}, ${gain >= 0 ? "+" : ""}${pct}%). Note: prices reflect your latest manually recorded valuations.`
        : "No investments are tracked yet. Add holdings in the Invest tab to track portfolio returns.",
      facts: [
        { label: "Portfolio Value", value: fmtMoney(ctx.investmentValue, c) },
        { label: "Invested Principal", value: fmtMoney(ctx.investmentCost, c) },
        { label: "Unrealized P&L", value: `${gain >= 0 ? "+" : "−"}${fmtMoney(Math.abs(gain), c)} (${pct}%)` },
      ],
    };
  }

  if (/\b(goal|goals|faster|achieve|target)\b/.test(q)) {
    if (!ctx.goals.length) {
      return { intent: "goals", answer: "You have no active savings goals yet. Create one in the Goal tab to get a monthly contribution plan.", facts: [] };
    }
    const surplus = Math.max(0, ctx.effectiveMonthlyIncome - ctx.monthSpent - ctx.monthlyBillsCommitment);
    const topCat = ctx.sortedCats[0];
    const cut15 = topCat ? Math.round(topCat[1] * 0.15) : 0;
    return {
      intent: "goals",
      answer: `You have ${ctx.goals.length} goal(s) and ~${fmtMoney(surplus, c)}/mo free surplus after spending and bills.${topCat && cut15 > 0 ? ` Trimming 15% from ${topCat[0]} frees an extra ${fmtMoney(cut15, c)}/mo to fund Essential and Important goals faster.` : " Prioritize Essential goals in the Goal Planner to fund them first."}`,
      facts: [
        { label: "Active Goals", value: String(ctx.goals.length) },
        { label: "Free Monthly Surplus", value: fmtMoney(surplus, c) },
        ...(topCat && cut15 > 0 ? [{ label: `15% ${topCat[0]} trim`, value: `+${fmtMoney(cut15, c)}/mo` }] : []),
      ],
    };
  }

  return {
    intent: "overview",
    answer: `Here is your snapshot in ${c}: Net Worth is ${fmtMoney(ctx.netWorth, c)}, Liquid Cash & Bank is ${fmtMoney(ctx.bankAndCashAssets, c)}, this month's spending is ${fmtMoney(ctx.monthSpent, c)}, and upcoming bills total ${fmtMoney(ctx.monthlyBillsCommitment, c)}/mo. Ask me about spending, top categories, bills, net worth, investments, or goals.`,
    facts: [
      { label: "Net Worth", value: fmtMoney(ctx.netWorth, c) },
      { label: "Monthly Spend", value: fmtMoney(ctx.monthSpent, c) },
      { label: "Monthly Bills", value: fmtMoney(ctx.monthlyBillsCommitment, c) },
    ],
  };
}

async function answerFinancialQuestion(userId, question) {
  const ctx = await computeFinancialContext(userId);
  if (!ctx.profile?.ai_assistant_enabled) {
    const err = new Error("Enable the AI Financial Assistant in Settings before querying your financial data.");
    err.status = 403;
    err.code = "AI_CONSENT_REQUIRED";
    throw err;
  }
  const result = answerFromMetrics(question, ctx);
  return {
    ...result,
    currency: ctx.baseCurrency,
    generatedAt: new Date().toISOString(),
    source: "deterministic-ledger-engine",
  };
}

module.exports = {
  parseNaturalLanguageTransaction,
  answerFinancialQuestion,
  answerFromMetrics,
};
