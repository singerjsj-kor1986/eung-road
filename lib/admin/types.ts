import { ActiveScheduleStatus } from '@/lib/schedule/types';

export const WORK_METHODS = [
  { id: 'fusion', label: '융착식 도색' },
  { id: 'paint', label: '페인트 도색' },
  { id: 'slip', label: '미끄럼방지 포장' },
  { id: 'facility', label: '도로 시설물 설치' },
  { id: 'other', label: '기타' },
] as const;

export type WorkMethod = (typeof WORK_METHODS)[number]['id'];

/** 현장 등록의 시공 항목. 한 현장에 여러 개를 저장합니다. */
export const SITE_ITEMS = [
  { id: 'fusion', label: '융착식' },
  { id: 'paint', label: '페인트' },
  { id: 'slip', label: '미끄럼방지' },
  { id: 'bollard', label: '탄력봉' },
  { id: 'stopper', label: '카스토퍼' },
  { id: 'other', label: '기타' },
] as const;

export type SiteItemId = (typeof SITE_ITEMS)[number]['id'];

/** 예전 단일 공법. 새 목록에는 없지만 기존 행을 보존할 때 함께 둡니다. */
export const LEGACY_SITE_ITEMS = [
  { id: 'facility', label: '도로 시설물 설치' },
  { id: 'mma', label: '상온형(MMA)' },
  { id: 'water', label: '수용성' },
] as const;

export type LegacySiteItemId = (typeof LEGACY_SITE_ITEMS)[number]['id'];
export type WorkItemId = SiteItemId | LegacySiteItemId;
export type StoredMethod = WorkItemId;

/** 관리자만 보는 현장 원본. 상세 주소, 현장명, 지도 링크, 메모, 업체, 연락처는 공개 홈으로 나가지 않습니다. */
export interface FieldJob {
  id: string;
  workDate: string;
  /** 종료일. 없으면 시작일과 같은 하루 공사. */
  endDate: string;
  /** 시공 제외일. 공개 홈으로 나가지 않습니다. */
  excludedDates: string[];
  /** 시·군·구로 정규화된 지역 */
  region: string;
  addressDetail: string;
  /** 동, 출입구 등 상세 위치. 공개 홈으로 나가지 않습니다. */
  locationNote: string;
  /** 확정한 위도. 없으면 null. 공개 홈으로 나가지 않습니다. */
  latitude: number | null;
  /** 확정한 경도. 없으면 null. 공개 홈으로 나가지 않습니다. */
  longitude: number | null;
  /** GPS 오차 반경(미터). 공개 홈으로 나가지 않습니다. */
  locationAccuracyM: number | null;
  siteName: string;
  /** 업체명 또는 담당자명. 공개 홈으로 나가지 않습니다. */
  clientName: string;
  /** 연락처. 공개 홈으로 나가지 않습니다. */
  contactPhone: string;
  /** 시공 실적 메뉴가 읽는 대표 공법. 시공 항목이 여러 개면 기존 공법 중 첫 값입니다. */
  method: WorkMethod;
  /** 저장된 시공 항목. 비어 있는 과거 행은 method에서 복원합니다. */
  workItems: WorkItemId[];
  /** 첫 시공 항목. 시공 실적은 이 값이 아니라 method를 사용합니다. */
  siteMethod: StoredMethod;
  /** 기타 항목의 직접 입력. 공개 홈으로 나가지 않습니다. */
  methodDetail: string;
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
  /** 직원 등록자. 대표 관리자 또는 연결 전 기록은 null. 공개 홈으로 나가지 않습니다. */
  createdByStaffId: string | null;
  /** 직원 수정·실적 작성자. 공개 홈으로 나가지 않습니다. */
  updatedByStaffId: string | null;
  /** 등록 당시 계정 이름. 과거 기록은 null이며 임의로 채우지 않습니다. */
  createdByName: string | null;
  /** 마지막 수정 계정 이름. 과거 기록은 null입니다. */
  updatedByName: string | null;
  /** 논리 삭제 시각. 일반 목록과 공개 일정에서는 제외합니다. */
  deletedAt: string | null;
  deleteReason: string | null;
  deletedByName: string | null;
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
  endDate: string;
  excludedDates: string[];
  region: string;
  addressDetail: string;
  /** 동, 출입구 등 상세 위치. 공개 홈으로 나가지 않습니다. */
  locationNote: string;
  /** 확정한 위도. 없으면 null. 공개 홈으로 나가지 않습니다. */
  latitude: number | null;
  /** 확정한 경도. 없으면 null. 공개 홈으로 나가지 않습니다. */
  longitude: number | null;
  /** GPS 오차 반경(미터). 공개 홈으로 나가지 않습니다. */
  locationAccuracyM: number | null;
  siteName: string;
  clientName: string;
  contactPhone: string;
  method: WorkMethod;
  workItems: WorkItemId[];
  siteMethod: StoredMethod;
  methodDetail: string;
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
  /** 사진을 올린 직원. 공개 홈으로 나가지 않습니다. */
  uploadedByStaffId: string | null;
}

export interface AdminDataStatus {
  configured: boolean;
  jobs: FieldJob[];
}

export type PerformanceStatus = 'draft' | 'completed';

export const PERFORMANCE_READY = '시공 실적을 저장하려면 Supabase SQL Editor에서 supabase/performance.sql 을 한 번 실행하세요. 기존 현장과 사진은 삭제되지 않습니다.';

/** 현장 하나에 연결된 시공 실적. 현장 원본과 기존 완료 표시는 바꾸지 않습니다. */
export interface PerformanceLine {
  id: string;
  method: WorkMethod;
  workItem: string;
  color: string;
  widthMm: number | null;
  lengthM: number | null;
  areaM2: number | null;
  placeCount: number | null;
  sortOrder: number;
}

export interface PerformanceRecord {
  id: string;
  jobId: string;
  status: PerformanceStatus;
  note: string;
  completedAt: string | null;
  updatedAt: string;
  lines: PerformanceLine[];
}

export interface PerformanceSummary {
  jobId: string;
  status: PerformanceStatus;
  lineCount: number;
  updatedAt: string;
}
