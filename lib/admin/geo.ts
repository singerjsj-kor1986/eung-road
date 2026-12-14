/** 현장 GPS 좌표. 공개 홈페이지로 내보내지 않습니다. */
export interface GeoFix {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

export function accuracyGrade(meters: number): '매우 양호' | '양호' | '보통' | '재측정 권장' {
  if (meters <= 5) return '매우 양호';
  if (meters <= 10) return '양호';
  if (meters <= 20) return '보통';
  return '재측정 권장';
}

export function inKorea(latitude: number, longitude: number): boolean {
  return latitude >= 33 && latitude <= 39.5 && longitude >= 124 && longitude <= 132.5;
}

export function formatCoordinate(value: number): string {
  return value.toFixed(6);
}
