import { readFileSync } from "node:fs";

export const DEMO_USER_ID = "demo-user";

type AccountStatus = "active" | "suspended";
type InvoiceStatus = "open" | "paid" | "overdue";

interface Invoice {
  id: string;
  status: InvoiceStatus;
  dueOn: string;
  amountMinor: number;
  currency: string;
}

interface Activity {
  id: string;
  occurredOn: string;
  description: string;
}

interface AccountFixture {
  users: { id: string; name: string; accountId: string }[];
  accounts: { id: string; status: AccountStatus; invoices: Invoice[]; activity: Activity[] }[];
}

export type AccountReport = {
  accountId: string;
  owner: string;
  status: AccountStatus;
  needsAttention: { invoiceId: string; message: string }[];
  recentActivity: Activity[];
  invoices: Invoice[];
};

export interface AccountService {
  getReport(userId: string): AccountReport | undefined;
}

export class InMemoryAccountService implements AccountService {
  private readonly fixture: AccountFixture;

  constructor(fixture: AccountFixture = JSON.parse(readFileSync(new URL("../../data/accounts.json", import.meta.url), "utf8"))) {
    this.fixture = structuredClone(fixture);
  }

  getReport(userId: string): AccountReport | undefined {
    const user = this.fixture.users.find(({ id }) => id === userId);
    const account = this.fixture.accounts.find(({ id }) => id === user?.accountId);
    if (!user || !account) return undefined;

    const invoices = account.invoices.toSorted((a, b) => b.dueOn.localeCompare(a.dueOn));
    const recentActivity = account.activity.toSorted((a, b) => b.occurredOn.localeCompare(a.occurredOn)).slice(0, 5);
    return structuredClone({
      accountId: account.id,
      owner: user.name,
      status: account.status,
      needsAttention: invoices.filter(({ status }) => status === "overdue").map(({ id, dueOn }) => ({
        invoiceId: id,
        message: `Invoice ${id} is overdue (due ${dueOn}).`,
      })),
      recentActivity,
      invoices,
    });
  }
}
