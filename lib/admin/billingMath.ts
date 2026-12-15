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
  /** 확정 정산 합계. 확정 전이면 0입니다. */
  settlementTotal: number;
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

/** 수금 완료는 확정 정산, 미청구 0원, 청구 후 미수 0원, 금액이 있는 입금이 모두 있을 때만입니다. */
export function deriveWorkflow(input: WorkflowInput): WorkflowStatus {
  if (!input.confirmed) return 'settlement_pending';
  const validPayments = input.payments.filter((amount) => amount > 0);
  const paid = paidTotal(validPayments);
  const unbilled = unbilledAmount(true, input.settlementTotal, input.hasInvoice, input.invoiceAmount);
  const outstanding = billedOutstanding(input.hasInvoice, input.invoiceAmount, paid);
  if (unbilled === 0 && outstanding === 0 && validPayments.length > 0) return 'collected';
  if (!input.hasInvoice) return 'invoice_pending';
  if (validPayments.length === 0) return 'payment_pending';
  if (paid < input.invoiceAmount) return 'partial';
  return 'invoice_pending';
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

/** 미청구가 남아 있으면 청구분을 모두 입금해도 총 미회수금액에 포함합니다. 현장별로 0원 미만은 만들지 않습니다. */
export function uncollectedAmount(_status: WorkflowStatus, unbilled: number, billedOutstandingAmount: number): number {
  return Math.max(0, unbilled) + Math.max(0, billedOutstandingAmount);
}

export function displayWorkflow(status: WorkflowStatus, overdue: boolean): string {
  if (overdue && (status === 'payment_pending' || status === 'partial')) return '입금 지연';
  return WORKFLOW_LABEL[status];
}
