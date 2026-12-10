export const DEFAULT_WEATHER_REGION = '경상북도 고령군';

export const WEATHER_SOURCE_LABEL = '기상청 단기예보·중기예보';

export type WeatherIconKind = 'clear' | 'partly' | 'cloudy' | 'rain' | 'snow' | 'sleet' | 'shower';

export interface DailyWeather {
  /** 요청에 넣은 지역 문자열. 홈 화면이 일정 지역과 맞출 때 사용합니다. */
  requested: string;
  /** 실제 예보에 사용한 시·군·구 */
  region: string;
  date: string;
  icon: WeatherIconKind | null;
  label: string | null;
  tmin: number | null;
  tmax: number | null;
  pop: number | null;
  source: '단기예보' | '중기예보';
  issuedAt: string;
  /** 중기기온 예보구역. 단기예보 격자 날짜에는 없습니다. */
  tempZone: string | null;
}

export interface HourlyWeather {
  time: string;
  icon: WeatherIconKind | null;
  label: string | null;
  temp: number | null;
  pop: number | null;
  pcp: string | null;
  sno: string | null;
  reh: number | null;
  wsd: number | null;
}

export interface WeatherAdvisory {
  code: 'rain' | 'snow' | 'cold' | 'wind';
  label: string;
  detail: string;
}

export interface PublicWeatherResponse {
  available: boolean;
  reason: string | null;
  source: string;
  fetchedAt: string | null;
  days: DailyWeather[];
  unmatched: string[];
}

export interface AdminWeatherPoint {
  requested: string;
  region: string | null;
  date: string;
  issuedAt: string | null;
  daily: DailyWeather | null;
  hours: HourlyWeather[];
  advisories: WeatherAdvisory[];
  note: string | null;
}

export interface AdminWeatherResponse {
  available: boolean;
  reason: string | null;
  source: string;
  fetchedAt: string | null;
  points: AdminWeatherPoint[];
}
