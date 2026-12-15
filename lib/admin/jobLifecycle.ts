import { getSupabaseServerKey } from './repository';

export const LIFECYCLE_SQL_HINT = '완료취소와 논리 삭제를 쓰려면 Supabase SQL Editor에서 supabase/job-lifecycle.sql 을 실행하세요. 기존 현장, 사진, 대금, 근무 기록은 삭제되지 않습니다.';

const MESSAGES: Record<string, string> = {
  owner_only: '삭제와 복구는 대표만 할 수 있습니다.',
  manager_only: '완료취소는 대표 또는 경리만 할 수 있습니다.',
  missing_job: '현장을 찾지 못했습니다.',
  already_deleted: '이미 삭제된 현장입니다.',
  name_mismatch: '현장명이 일치하지 않아 삭제하지 않았습니다.',
  has_money: '청구 또는 입금 이력이 있습니다. 청구금액을 0원으로 바꾸거나 입금을 취소해도 삭제와 완료취소를 할 수 없습니다. 별도 정정 절차로 처리하세요.',
  settlement_locked: '청구 또는 입금 이후에는 확정 정산을 임시 저장으로 되돌리거나, 사유 없이 금액을 바꿀 수 없습니다.',
  settlement_reason: '확정된 정산을 바꾸려면 변경 사유를 2자 이상 남기세요.',
  settlement_conflict: '다른 관리자가 먼저 정산을 저장했습니다. 최신 내용을 다시 불러온 뒤 수정하세요.',
  settlement_legacy: '참고 물량, 비고 또는 조정금액이 있는 정산은 이전 화면에서 저장할 수 없습니다. 최신 정산 화면에서 저장하세요.',
  invoice_reason: '청구금액을 바꾸려면 변경 사유를 2자 이상 남기세요.',
  missing_payment: '취소할 입금 기록을 찾지 못했습니다.',
  job_move: '사진과 대금 기록은 다른 현장으로 옮길 수 없습니다.',
  lifecycle_column: '삭제 상태와 정산 복구 정보는 현장 수정으로 바꿀 수 없습니다.',
  has_settlement: '확정 정산이 있습니다. 정산취소와 사유를 확인한 뒤에 처리하세요.',
  not_closed: '시공완료된 현장만 완료취소할 수 있습니다.',
  not_deleted: '삭제된 현장이 아닙니다.',
  reason_required: '사유를 2자 이상 입력하세요.',
  deleted_job: '삭제된 현장은 수정하거나 대금을 변경할 수 없습니다.',
  not_billable: '시공완료된 현장만 대금을 저장할 수 있습니다.',
  sheet_photo: '이 현장의 사진만 사진대지에 넣을 수 있습니다.',
  physical_delete: '현장은 영구 삭제하지 않습니다.',
  payment_keep: '입금 기록은 지우지 않습니다. 입금취소로 금액과 사유를 남기세요.',
  invoice_direct: '청구금액은 청구 정정으로만 바꿀 수 있습니다. 변경 사유가 이력에 남습니다.',
  invoice_keep: '청구 기록은 지우지 않습니다. 금액 변경은 청구 정정으로 남기세요.',
  reopen_blocked: '시공완료된 현장은 현장 수정으로 완료취소할 수 없습니다. 완료취소를 사용하세요. 청구나 입금이 있으면 완료취소할 수 없습니다.',
};

export class JobLifecycleError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function messageFromBody(body: string): string {
  for (const [code, message] of Object.entries(MESSAGES)) {
    if (body.includes(code)) return message;
  }
  if (body.includes('PGRST202') || body.includes('42883') || body.includes('job-lifecycle')) return LIFECYCLE_SQL_HINT;
  return '';
}

async function rpc(name: string, args: Record<string, unknown>): Promise<void> {
  const base = process.env.SUPABASE_URL?.replace(/\/$/, '');
  const key = getSupabaseServerKey();
  if (!base || !key) throw new JobLifecycleError('데이터베이스가 연결되지 않았습니다.', 503);
  const response = await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST',
    cache: 'no-store',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(args),
  });
  if (response.ok) return;
  const body = await response.text();
  const known = messageFromBody(body);
  if (known === LIFECYCLE_SQL_HINT || body.includes('PGRST202') || body.includes('42883')) {
    throw new JobLifecycleError(LIFECYCLE_SQL_HINT, 503);
  }
  if (known) throw new JobLifecycleError(known, known === MESSAGES.owner_only || known === MESSAGES.manager_only ? 403 : 400);
  throw new JobLifecycleError('현장 상태를 바꾸지 못했습니다.', 500);
}

/** 잠금과 대금 저장을 한 데이터베이스 함수 안에서 끝냅니다. 함수가 없으면 잠금 없는 저장으로 넘어가지 않습니다. */
export async function commitBillingChange(name: string, args: Record<string, unknown>): Promise<void> {
  await rpc(name, args);
}

export async function reopenFieldJob(input: {
  jobId: string;
  reason: string;
  actorName: string;
  actorRole: string;
  voidSettlement: boolean;
}): Promise<void> {
  await rpc('reopen_field_job', {
    p_job_id: input.jobId,
    p_reason: input.reason,
    p_actor_name: input.actorName,
    p_actor_role: input.actorRole,
    p_void: input.voidSettlement,
  });
}

export async function softDeleteFieldJob(input: {
  jobId: string;
  reason: string;
  siteName: string;
  actorName: string;
  actorRole: string;
  voidSettlement: boolean;
}): Promise<void> {
  await rpc('soft_delete_field_job', {
    p_job_id: input.jobId,
    p_reason: input.reason,
    p_site_name: input.siteName,
    p_actor_name: input.actorName,
    p_actor_role: input.actorRole,
    p_void: input.voidSettlement,
  });
}

export async function restoreFieldJob(input: {
  jobId: string;
  reason: string;
  actorName: string;
  actorRole: string;
}): Promise<void> {
  await rpc('restore_field_job', {
    p_job_id: input.jobId,
    p_reason: input.reason,
    p_actor_name: input.actorName,
    p_actor_role: input.actorRole,
  });
}
