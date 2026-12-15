'use client';

export interface ApprovalCounts {
  pending: number;
  older: number;
  review: number;
  total: number;
}

const listeners = new Set<(counts: ApprovalCounts) => void>();
let cache: { at: number; data: ApprovalCounts } | null = null;
let inflight: Promise<ApprovalCounts | null> | null = null;

export function subscribeApprovalCounts(listener: (counts: ApprovalCounts) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function loadApprovalCounts(force = false) {
  if (!force && cache && Date.now() - cache.at < 30000) return Promise.resolve(cache.data);
  if (inflight) return inflight;
  inflight = fetch('/api/admin/daily-shifts?counts=1')
    .then(async (response) => {
      if (!response.ok) return null;
      const data = await response.json() as Partial<ApprovalCounts>;
      const next = {
        pending: data.pending ?? 0,
        older: data.older ?? 0,
        review: data.review ?? 0,
        total: data.total ?? 0,
      };
      cache = { at: Date.now(), data: next };
      listeners.forEach((listener) => listener(next));
      return next;
    })
    .catch(() => null)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}
