export type VatMode = 'exclusive' | 'inclusive' | 'none';
export type WorkflowStatus = 'settlement_pending' | 'invoice_pending' | 'payment_pending' | 'partial' | 'collected';

export const WORKFLOW_LABEL: Record<WorkflowStatus, string> = {
  settlement_pending: '정산 대기',
  invoice_pending: '청구 대기',
  payment_pending: '입금 대기',
  partial: '부분 입금',
  collected: '수금 완료',
};

export interface MoneyLine {
  quantity: number;
  unitPrice: number;
}

export interface MoneySummary {
  supply: number;
  vat: number;
  total: number;
}

export interface WorkflowInput {
  confirmed: boolean;
  hasInvoice: boolean;
  invoiceAmount: number;
  payments: number[];
}

export function lineAmount(quantity: number, unitPrice: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0;
  return Math.round(quantity * unitPrice);
}

export function summarize(amounts: number[], vatMode: VatMode): MoneySummary {
  const base = amounts.reduce((sum, amount) => sum + amount, 0);
  if (vatMode === 'none') return { supply: base, vat: 0, total: base };
  if (vatMode === 'inclusive') {
    const supply = Math.round(base / 1.1);
    return { supply, vat: base - supply, total: base };
  }
  const vat = Math.round(base * 0.1);
  return { supply: base, vat, total: base + vat };
}

export function paidTotal(payments: number[]): number {
  return payments.reduce((sum, amount) => sum + amount, 0);
}

/** 입금 기록이 없으면 청구액과 관계없이 수금 완료가 되지 않습니다. */
export function deriveWorkflow(input: WorkflowInput): WorkflowStatus {
  if (!input.confirmed) return 'settlement_pending';
  if (!input.hasInvoice) return 'invoice_pending';
  if (input.payments.length === 0) return 'payment_pending';
  if (paidTotal(input.payments) < input.invoiceAmount) return 'partial';
  return 'collected';
}

export function unbilledAmount(confirmed: boolean, settlementTotal: number, hasInvoice: boolean, invoiceAmount: number): number {
  if (!confirmed) return 0;
  if (!hasInvoice) return settlementTotal;
  return Math.max(0, settlementTotal - invoiceAmount);
}

export function billedOutstanding(hasInvoice: boolean, invoiceAmount: number, paid: number): number {
  if (!hasInvoice) return 0;
  return Math.max(0, invoiceAmount - paid);
}

export function overpaidAmount(hasInvoice: boolean, invoiceAmount: number, paid: number, paymentCount: number): number {
  if (!hasInvoice || paymentCount === 0) return 0;
  return Math.max(0, paid - invoiceAmount);
}

export function isOverdue(dueOn: string, today: string, status: WorkflowStatus): boolean {
  if (!dueOn || !today) return false;
  if (status !== 'payment_pending' && status !== 'partial') return false;
  return dueOn < today;
}

export function formatWon(amount: number): string {
  return `${new Intl.NumberFormat('ko-KR').format(amount)}원`;
}
