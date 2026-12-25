export function formatCurrency(amount: number, currency = "INR"): string {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount);
  } catch {
    return `${currency} ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount)}`;
  }
}

export function localIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatAccountLabel(
  account: { id: string; name: string; currency: string; accountMask?: string | null },
  allAccounts: Array<{ id: string; name: string; currency: string; accountMask?: string | null }> = [],
): string {
  const base = `${account.name}${account.accountMask ? ` · ••${account.accountMask}` : ""} · ${account.currency}`;
  const duplicates = allAccounts.filter(
    (item) => item.name === account.name && (item.accountMask || "") === (account.accountMask || "") && item.currency === account.currency,
  );
  if (duplicates.length > 1) {
    const idx = duplicates.findIndex((item) => item.id === account.id);
    return `${base} (#${idx + 1})`;
  }
  return base;
}
