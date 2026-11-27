import { fromJsonSchema, type AuthInfo, type CallToolResult } from "@modelcontextprotocol/server";
import type { AccountReport, AccountService } from "./account-service/index.js";
import { READ_SCOPE } from "./config.js";

export const ACCOUNT_REPORT_TOOL = "get_account_report";

const text = { type: "string" } as const;
const date = { type: "string", format: "date" } as const;
const needsAttention = {
  invoiceId: text,
  message: text,
};
const activity = {
  id: text,
  occurredOn: date,
  description: text,
};
const invoice = {
  id: text,
  status: { enum: ["open", "paid", "overdue"] },
  dueOn: date,
  amountMinor: { type: "integer", minimum: 0 } as const,
  currency: { type: "string", pattern: "^[A-Z]{3}$" } as const,
};

export const accountReportSchema = fromJsonSchema<AccountReport>({
  type: "object",
  additionalProperties: false,
  required: ["accountId", "owner", "status", "needsAttention", "recentActivity", "invoices"],
  properties: {
    accountId: text,
    owner: text,
    status: { enum: ["active", "suspended"] },
    needsAttention: {
      type: "array",
      items: { type: "object", properties: needsAttention, required: Object.keys(needsAttention), additionalProperties: false },
    },
    recentActivity: {
      type: "array",
      maxItems: 5,
      items: { type: "object", properties: activity, required: Object.keys(activity), additionalProperties: false },
    },
    invoices: {
      type: "array",
      items: {
        type: "object",
        properties: invoice,
        required: Object.keys(invoice),
        additionalProperties: false,
      },
    },
  },
});

export function getAccountReport(service: AccountService, authInfo: AuthInfo | undefined): CallToolResult {
  if (!authInfo?.scopes.includes(READ_SCOPE)) {
    return { isError: true, content: [{ type: "text", text: `This tool requires the ${READ_SCOPE} scope.` }] };
  }

  const userId = authInfo.extra?.["userId"];
  const report = typeof userId === "string" ? service.getReport(userId) : undefined;
  if (!report) {
    return { isError: true, content: [{ type: "text", text: "No account is linked to this user." }] };
  }

  const count = report.needsAttention.length;
  const attention = count === 0
    ? "No items need attention."
    : `${count} ${count === 1 ? "item needs" : "items need"} attention. ${report.needsAttention[0]!.message}`;
  return {
    content: [{ type: "text", text: `${report.owner}'s account is ${report.status}. ${attention}` }],
    structuredContent: report,
  };
}
