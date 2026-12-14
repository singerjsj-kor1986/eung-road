export type AdminRole = 'owner' | 'bookkeeper' | 'employee' | 'daily';

/** 서버가 확인한 관리자. 공개 홈 응답에 넣지 않습니다. */
export interface AdminActor {
  role: AdminRole;
  name: string;
  email: string | null;
  staffId: string | null;
  accountId: string | null;
}
