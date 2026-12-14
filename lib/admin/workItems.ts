import { LEGACY_SITE_ITEMS, SITE_ITEMS, WORK_METHODS, WorkItemId, WorkMethod } from './types';

const ORDER = [...SITE_ITEMS.map((item) => item.id), ...LEGACY_SITE_ITEMS.map((item) => item.id)];
const ALLOWED = new Set<string>(ORDER);
const LEGACY_METHODS = new Set<string>(WORK_METHODS.map((item) => item.id));

export function isWorkItemId(value: string): value is WorkItemId {
  return ALLOWED.has(value);
}

export function workItemLabel(id: string): string {
  return SITE_ITEMS.find((item) => item.id === id)?.label
    ?? LEGACY_SITE_ITEMS.find((item) => item.id === id)?.label
    ?? WORK_METHODS.find((item) => item.id === id)?.label
    ?? id;
}

/** 화면 순서로 정렬하고 중복을 제거합니다. */
export function normalizeWorkItems(values: string[]): WorkItemId[] {
  const selected = new Set(values.filter(isWorkItemId));
  return ORDER.filter((id) => selected.has(id));
}

/** 시공 실적과 기존 method 열이 읽는 대표 공법. */
export function primaryWorkMethod(items: WorkItemId[]): WorkMethod {
  const match = items.find((id): id is WorkMethod => LEGACY_METHODS.has(id));
  return match ?? 'other';
}

/** 항목 열이 없던 기존 현장을 단일 항목으로 보여 줍니다. */
export function workItemsFromMethod(method: string): WorkItemId[] {
  if (isWorkItemId(method)) return [method];
  if (LEGACY_METHODS.has(method)) return [method as WorkItemId];
  return ['other'];
}

/** 기존 다섯 공법 하나만 고른 경우에는 새 열 없이도 저장할 수 있습니다. */
export function storesOnlyLegacyMethod(items: WorkItemId[], method: WorkMethod): boolean {
  return items.length === 1 && items[0] === method && LEGACY_METHODS.has(method);
}
