export type AccountType = "bank" | "cash" | "credit";

export interface Account {
  id: string;
  user_id?: string;
  name: string;
  type: AccountType | string;
  balance: number;
  currency: string;
  institution_name?: string | null;
  account_mask?: string | null;
  created_at?: string;
  updated_at?: string;
}

export type TransactionType = "income" | "expense" | "transfer";
export type TransactionSource = "manual" | "csv" | "sms" | "bill_payment";

export interface Transaction {
  id: string;
  user_id?: string;
  account_id: string;
  to_account_id?: string | null;
  type: TransactionType;
  amount: number;
  currency: string;
  to_amount?: number | null;
  to_currency?: string | null;
  exchange_rate?: number | null;
  category: string;
  description: string;
  note?: string;
  date: string;
  source?: TransactionSource;
  created_at?: string;
  updated_at?: string;
}

export type DueDirection = "i_owe" | "owed_to_me";

export interface DueRecord {
  id: string;
  user_id?: string;
  person_name: string;
  amount: number;
  currency: string;
  paid_amount: number;
  direction: DueDirection;
  due_date?: string;
  note?: string;
  is_settled?: boolean;
  created_at?: string;
  updated_at?: string;
}

export type InvestmentType = "stocks" | "mutual_funds" | "gold" | "fd" | "crypto" | "real_estate" | "other";
export type InvestmentTxType = "buy" | "sell" | "sip" | "dividend";

export type GoalPriority = "essential" | "important" | "flexible";

export type BillFrequency = "weekly" | "monthly" | "quarterly" | "yearly";
export type BillStatus = "upcoming" | "paid" | "overdue";
