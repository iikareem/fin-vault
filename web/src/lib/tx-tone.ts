/** Icon-tile tint for a row (see spec §6, "Icon tint rule"). */
export type Tone = "red" | "green" | "amber" | "sky" | "violet" | "neutral";

/** Category names (stored English `name`) that are money moves, not spending. */
const MOVE_CATEGORIES = new Set([
  "Wallet transfer",
  "Cash withdrawal",
  "Outside loan",
  "Loan repaid",
  "Loan collected",
  "Loan received",
]);

export function txTone(tx: {
  type: string;
  categoryName?: string;
  fromSavings?: boolean;
}): Tone {
  if (tx.categoryName && MOVE_CATEGORIES.has(tx.categoryName)) return "sky";
  if (tx.type === "INCOME") return "green";
  if (tx.type === "TRACK") return "neutral";
  if (tx.type !== "EXPENSE" && tx.type !== "REIMBURSEMENT") return "neutral";
  return tx.fromSavings ? "amber" : "red";
}

/** Amount color — identical to today's rule: income green, track muted, else red. */
export function amountTone(type: string): "pos" | "neg" | "muted" {
  if (type === "INCOME") return "pos";
  if (type === "TRACK") return "muted";
  return "neg";
}
