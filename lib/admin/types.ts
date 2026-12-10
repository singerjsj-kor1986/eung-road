import { ActiveScheduleStatus } from '@/lib/schedule/types';

export const WORK_METHODS = [
  { id: 'fusion', label: '융착식 도색' },
  { id: 'paint', label: '페인트 도색' },
  { id: 'slip', label: '미끄럼방지 포장' },
  { id: 'facility', label: '도로 시설물 설치' },
  { id: 'other', label: '기타' },
] as const;

export type WorkMethod = (typeof WORK_METHODS)[number]['id'];

/** 관리자만 보는 현장 원본. 상세 주소, 현장명, 지도 링크, 메모는 공개 홈으로 나가지 않습니다. */
export interface FieldJob {
  id: string;
  workDate: string;
  /** 시·군·구로 정규화된 지역 */
  region: string;
  addressDetail: string;
  siteName: string;
  method: WorkMethod;
  status: ActiveScheduleStatus;
  naverMapUrl: string | null;
  internalMemo: string | null;
  isPublic: boolean;
  completedAt: string | null;
  /** 한국 표준시 기준 시계 시간. 없으면 null. 공개 홈으로 나가지 않습니다. */
  startTime: string | null;
  endTime: string | null;
  /** 같은 날짜 안의 작업 순서. 공개 홈으로 나가지 않습니다. */
  workOrder: number;
  createdAt: string;
  updatedAt: string;
}

/** 공개 홈에 전달할 수 있는 유일한 일정 형태 */
export interface PublicScheduleItem {
  id: string;
  date: string;
  region: string;
  status: ActiveScheduleStatus;
}

export interface FieldJobInput {
  workDate: string;
  region: string;
  addressDetail: string;
  siteName: string;
  method: WorkMethod;
  status: ActiveScheduleStatus;
  naverMapUrl: string;
  internalMemo: string;
  isPublic: boolean;
  startTime: string;
  endTime: string;
  workOrder: number;
}

export const PHOTO_PHASES = [
  { id: 'before', label: '시공 전' },
  { id: 'during', label: '시공 중' },
  { id: 'after', label: '시공 후' },
] as const;

export type PhotoPhase = (typeof PHOTO_PHASES)[number]['id'];

/** 관리자 전용 현장 사진. 저장 경로와 파일은 공개 응답에 넣지 않습니다. */
export interface FieldPhoto {
  id: string;
  jobId: string;
  phase: PhotoPhase;
  memo: string;
  capturedAt: string | null;
  uploadedAt: string;
  contentType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  originalName: string;
  sortOrder: number;
}

export interface AdminDataStatus {
  configured: boolean;
  jobs: FieldJob[];
}
