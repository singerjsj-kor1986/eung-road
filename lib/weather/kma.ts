import { getKoreaTodayKey, parseDateKey } from '@/lib/schedule/utils';
import { ForecastArea, resolveForecastAreas } from './regions';
import {
  AdminWeatherPoint,
  AdminWeatherResponse,
  DailyWeather,
  HourlyWeather,
  PublicWeatherResponse,
  WeatherAdvisory,
  WeatherIconKind,
  WEATHER_SOURCE_LABEL,
} from './types';

const DATA_GO_KR = 'https://apis.data.go.kr/1360000';
const SHORT_SLOTS = [2, 5, 8, 11, 14, 17, 20, 23];

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

interface ShortHour {
  date: string;
  time: string;
  tmp: number | null;
  tmn: number | null;
  tmx: number | null;
  pop: number | null;
  pty: number | null;
  sky: number | null;
  reh: number | null;
  wsd: number | null;
  pcp: string | null;
  sno: string | null;
}

interface ShortBundle {
  issuedAt: string;
  hours: ShortHour[];
}

interface MidDay {
  date: string;
  tmin: number | null;
  tmax: number | null;
  pop: number | null;
  label: string | null;
  icon: WeatherIconKind | null;
}

interface MidBundle {
  issuedAt: string;
  tempZone: string | null;
  days: MidDay[];
}

const shortCache = new Map<string, CacheEntry<ShortBundle | null>>();
const midCache = new Map<string, CacheEntry<MidBundle | null>>();
let keyParam: 'serviceKey' | 'ServiceKey' = 'serviceKey';

export function isKmaConfigured(): boolean {
  return getApiKey().length > 0;
}

function getApiKey(): string {
  return (process.env.KMA_API_KEY ?? '').trim();
}

function addDays(dateKey: string, days: number): string {
  const { year, month, day } = parseDateKey(dateKey);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getKoreaClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  let hour = Number(pick('hour'));
  if (hour === 24) hour = 0;
  return {
    dateKey: `${pick('year')}-${pick('month')}-${pick('day')}`,
    hour,
    minute: Number(pick('minute')),
  };
}

function kstToEpoch(dateKey: string, hour: number, minute: number): number {
  const { year, month, day } = parseDateKey(dateKey);
  return Date.UTC(year, month - 1, day, hour - 9, minute, 0);
}

function latestShortBase(now = new Date(), stepsBack = 0) {
  const clock = getKoreaClock(now);
  const shifted = getKoreaClock(new Date(kstToEpoch(clock.dateKey, clock.hour, clock.minute) - (10 + stepsBack * 180) * 60 * 1000));
  if (shifted.hour < 2) {
    return { date: addDays(shifted.dateKey, -1).replaceAll('-', ''), time: '2300' };
  }
  let slot = 2;
  for (const candidate of SHORT_SLOTS) {
    if (candidate <= shifted.hour) slot = candidate;
  }
  return { date: shifted.dateKey.replaceAll('-', ''), time: `${String(slot).padStart(2, '0')}00` };
}

function latestMidStamp(now = new Date(), stepsBack = 0, hour: '18' | '06' = '18') {
  const clock = getKoreaClock(now);
  const ready = hour === '06'
    ? clock.hour > 6 || (clock.hour === 6 && clock.minute >= 10)
    : clock.hour > 18 || (clock.hour === 18 && clock.minute >= 10);
  let dateKey = ready ? clock.dateKey : addDays(clock.dateKey, -1);
  dateKey = addDays(dateKey, -stepsBack);
  return `${dateKey.replaceAll('-', '')}${hour}00`;
}

function issuedAtFromStamp(stamp: string): string {
  return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(8, 10)}:${stamp.slice(10, 12)}:00+09:00`;
}

function compactDate(value: string): string {
  if (value.includes('-')) return value.slice(0, 10);
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string') return null;
  const parsed = Number(value.replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function meaningfulAmount(value: string | null, emptyWords: string[]): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!text || emptyWords.some((word) => text.includes(word)) || text === '0' || text === '-') return null;
  return text;
}

function skyLabel(sky: number | null, pty: number | null): { icon: WeatherIconKind; label: string } | null {
  if (pty === 1) return { icon: 'rain', label: '비' };
  if (pty === 2) return { icon: 'sleet', label: '비 또는 눈' };
  if (pty === 3) return { icon: 'snow', label: '눈' };
  if (pty === 4) return { icon: 'shower', label: '소나기' };
  if (sky === 1) return { icon: 'clear', label: '맑음' };
  if (sky === 3) return { icon: 'partly', label: '구름많음' };
  if (sky === 4) return { icon: 'cloudy', label: '흐림' };
  return null;
}

function iconFromText(text: string): { icon: WeatherIconKind; label: string } | null {
  if (!text) return null;
  if (text.includes('눈') && text.includes('비')) return { icon: 'sleet', label: '비 또는 눈' };
  if (text.includes('눈')) return { icon: 'snow', label: '눈' };
  if (text.includes('소나기')) return { icon: 'shower', label: '소나기' };
  if (text.includes('비')) return { icon: 'rain', label: '비' };
  if (text.includes('흐림')) return { icon: 'cloudy', label: '흐림' };
  if (text.includes('구름')) return { icon: 'partly', label: '구름많음' };
  if (text.includes('맑음')) return { icon: 'clear', label: '맑음' };
  return null;
}

function severeRank(icon: WeatherIconKind): number {
  if (icon === 'snow' || icon === 'sleet') return 5;
  if (icon === 'rain' || icon === 'shower') return 4;
  if (icon === 'cloudy') return 3;
  if (icon === 'partly') return 2;
  return 1;
}

function readPayload(payload: unknown): { code: string; items: Record<string, unknown>[]; total: number } {
  const response = (payload as { response?: { header?: { resultCode?: string }; body?: { totalCount?: number; items?: { item?: unknown } } } } | null)?.response;
  const code = String(response?.header?.resultCode ?? '');
  const raw = response?.body?.items?.item;
  const items = !raw ? [] : Array.isArray(raw) ? raw as Record<string, unknown>[] : [raw as Record<string, unknown>];
  return { code, items, total: Number(response?.body?.totalCount ?? items.length) };
}

function problemFromCode(code: string): string | null {
  if (code === '00' || code === '03') return null;
  if (code === '22') return '기상청 API 호출 한도를 초과했습니다.';
  if (code === '30' || code === '31' || code === '32') return '기상청 API 인증키를 확인하지 못했습니다.';
  return '기상청 예보를 불러오지 못했습니다.';
}

async function kmaGet(path: string, params: Record<string, string>): Promise<{ code: string; items: Record<string, unknown>[]; total: number }> {
  const key = getApiKey();
  if (!key) return { code: '', items: [], total: 0 };

  const requestOnce = async (paramName: 'serviceKey' | 'ServiceKey') => {
    const search = new URLSearchParams({ pageNo: '1', numOfRows: '1000', dataType: 'JSON', ...params });
    const query = key.includes('%')
      ? `${search.toString()}&${paramName}=${key}`
      : `${search.toString()}&${paramName}=${encodeURIComponent(key)}`;
    const response = await fetch(`${DATA_GO_KR}${path}?${query}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    const text = await response.text();
    try {
      return readPayload(JSON.parse(text));
    } catch {
      return { code: '', items: [], total: 0 };
    }
  };

  const first = await requestOnce(keyParam);
  const keyError = first.code === '30' || first.code === '31' || first.code === '10' || first.code === '11';
  if (!keyError) return first;
  const alternate = keyParam === 'serviceKey' ? 'ServiceKey' : 'serviceKey';
  const second = await requestOnce(alternate);
  if (second.code === '00') keyParam = alternate;
  return second.code ? second : first;
}

async function loadShort(nx: number, ny: number): Promise<ShortBundle | null> {
  const cacheKey = `${nx}:${ny}`;
  const cached = shortCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  let problem: string | null = null;
  for (let step = 0; step < 2; step += 1) {
    const base = latestShortBase(new Date(), step);
    const first = await kmaGet('/VilageFcstInfoService_2.0/getVilageFcst', {
      base_date: base.date,
      base_time: base.time,
      nx: String(nx),
      ny: String(ny),
    });
    problem = problemFromCode(first.code);
    if (first.code !== '00') continue;
    let items = first.items;
    let page = 1;
    while (items.length < first.total && page < 3) {
      page += 1;
      const next = await kmaGet('/VilageFcstInfoService_2.0/getVilageFcst', {
        pageNo: String(page),
        base_date: base.date,
        base_time: base.time,
        nx: String(nx),
        ny: String(ny),
      });
      if (next.code !== '00') break;
      items = items.concat(next.items);
    }
    const bundle = parseShort(items, `${base.date}${base.time}`);
    if (bundle.hours.length === 0) continue;
    shortCache.set(cacheKey, { expiresAt: Date.now() + 60 * 60 * 1000, value: bundle });
    return bundle;
  }

  shortCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, value: null });
  if (problem) lastProblem = problem;
  return null;
}

let lastProblem: string | null = null;

function parseShort(items: Record<string, unknown>[], stamp: string): ShortBundle {
  const grouped = new Map<string, ShortHour>();
  for (const item of items) {
    const date = compactDate(String(item.fcstDate ?? ''));
    const rawTime = String(item.fcstTime ?? '').padStart(4, '0');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || rawTime.length < 4) continue;
    const key = `${date} ${rawTime}`;
    const hour = grouped.get(key) ?? {
      date,
      time: `${rawTime.slice(0, 2)}:${rawTime.slice(2, 4)}`,
      tmp: null,
      tmn: null,
      tmx: null,
      pop: null,
      pty: null,
      sky: null,
      reh: null,
      wsd: null,
      pcp: null,
      sno: null,
    };
    const category = String(item.category ?? '');
    const value = item.fcstValue;
    if (category === 'TMP') hour.tmp = asNumber(value);
    else if (category === 'TMN') hour.tmn = asNumber(value);
    else if (category === 'TMX') hour.tmx = asNumber(value);
    else if (category === 'POP') hour.pop = asNumber(value);
    else if (category === 'PTY') hour.pty = asNumber(value);
    else if (category === 'SKY') hour.sky = asNumber(value);
    else if (category === 'REH') hour.reh = asNumber(value);
    else if (category === 'WSD') hour.wsd = asNumber(value);
    else if (category === 'PCP') hour.pcp = String(value ?? '');
    else if (category === 'SNO') hour.sno = String(value ?? '');
    grouped.set(key, hour);
  }
  return {
    issuedAt: issuedAtFromStamp(stamp),
    hours: [...grouped.values()].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)),
  };
}

async function loadMid(area: ForecastArea): Promise<MidBundle | null> {
  if (!area.landId || !area.tempId) return null;
  const cacheKey = `${area.landId}:${area.tempId}`;
  const cached = midCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const stamps = [latestMidStamp(new Date(), 0, '18'), latestMidStamp(new Date(), 1, '18'), latestMidStamp(new Date(), 0, '06')];
  for (const stamp of stamps) {
    const [land, temp] = await Promise.all([
      kmaGet('/MidFcstInfoService/getMidLandFcst', { regId: area.landId, tmFc: stamp }),
      kmaGet('/MidFcstInfoService/getMidTa', { regId: area.tempId, tmFc: stamp }),
    ]);
    const problem = problemFromCode(land.code) ?? problemFromCode(temp.code);
    if (problem) lastProblem = problem;
    if (land.code !== '00' && temp.code !== '00') continue;
    const days = parseMid(stamp, land.items[0], temp.items[0]);
    if (days.length === 0) continue;
    const bundle: MidBundle = { issuedAt: issuedAtFromStamp(stamp), tempZone: area.tempZone, days };
    midCache.set(cacheKey, { expiresAt: Date.now() + 3 * 60 * 60 * 1000, value: bundle });
    return bundle;
  }

  midCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60 * 1000, value: null });
  return null;
}

function parseMid(stamp: string, land?: Record<string, unknown>, temp?: Record<string, unknown>): MidDay[] {
  const base = compactDate(stamp.slice(0, 8));
  const days: MidDay[] = [];
  for (let offset = 3; offset <= 10; offset += 1) {
    const date = addDays(base, offset);
    const min = asNumber(temp?.[`taMin${offset}`]);
    const max = asNumber(temp?.[`taMax${offset}`]);
    let label: string | null = null;
    let icon: WeatherIconKind | null = null;
    let pop: number | null = null;
    if (offset >= 8) {
      const text = String(land?.[`wf${offset}`] ?? '');
      const parsed = iconFromText(text);
      label = parsed?.label ?? (text || null);
      icon = parsed?.icon ?? null;
      pop = asNumber(land?.[`rnSt${offset}`]);
    } else {
      const am = iconFromText(String(land?.[`wf${offset}Am`] ?? ''));
      const pm = iconFromText(String(land?.[`wf${offset}Pm`] ?? ''));
      const chosen = [am, pm].filter((item): item is { icon: WeatherIconKind; label: string } => item !== null)
        .sort((a, b) => severeRank(b.icon) - severeRank(a.icon))[0];
      label = chosen?.label ?? null;
      icon = chosen?.icon ?? null;
      const pops = [asNumber(land?.[`rnSt${offset}Am`]), asNumber(land?.[`rnSt${offset}Pm`])].filter((item): item is number => item !== null);
      pop = pops.length > 0 ? Math.max(...pops) : null;
    }
    if (min === null && max === null && pop === null && !label) continue;
    days.push({ date, tmin: min, tmax: max, pop, label, icon });
  }
  return days;
}

function summarizeShort(hours: ShortHour[], issuedAt: string, area: ForecastArea): DailyWeather[] {
  const byDate = new Map<string, ShortHour[]>();
  for (const hour of hours) {
    const list = byDate.get(hour.date) ?? [];
    list.push(hour);
    byDate.set(hour.date, list);
  }
  const days: DailyWeather[] = [];
  for (const [date, list] of byDate) {
    const tmins = list.map((hour) => hour.tmn).filter((value): value is number => value !== null);
    const tmaxs = list.map((hour) => hour.tmx).filter((value): value is number => value !== null);
    const temps = list.map((hour) => hour.tmp).filter((value): value is number => value !== null);
    const pops = list.map((hour) => hour.pop).filter((value): value is number => value !== null);
    const tmin = tmins.length > 0 ? Math.min(...tmins) : temps.length >= 2 ? Math.min(...temps) : null;
    const tmax = tmaxs.length > 0 ? Math.max(...tmaxs) : temps.length >= 2 ? Math.max(...temps) : temps.length === 1 ? temps[0] : null;
    const daytime = list.filter((hour) => hour.time >= '06:00' && hour.time <= '18:00');
    const sample = (daytime.length > 0 ? daytime : list)
      .map((hour) => skyLabel(hour.sky, hour.pty))
      .filter((item): item is { icon: WeatherIconKind; label: string } => item !== null)
      .sort((a, b) => severeRank(b.icon) - severeRank(a.icon))[0];
    if (!sample && tmins.length === 0 && tmaxs.length === 0 && temps.length === 0 && pops.length === 0) continue;
    days.push({
      requested: area.requested,
      region: area.region,
      date,
      icon: sample?.icon ?? null,
      label: sample?.label ?? null,
      tmin,
      tmax: tmin !== null && tmax !== null && tmin === tmax && tmins.length === 0 && tmaxs.length === 0 ? null : tmax,
      pop: pops.length > 0 ? Math.max(...pops) : null,
      source: '단기예보',
      issuedAt,
      tempZone: null,
    });
  }
  return days;
}

function midToDaily(bundle: MidBundle, area: ForecastArea): DailyWeather[] {
  return bundle.days.flatMap((day) => {
    if (!day.icon && day.tmin === null && day.tmax === null && day.pop === null) return [];
    return [{
      requested: area.requested,
      region: area.region,
      date: day.date,
      icon: day.icon,
      label: day.label,
      tmin: day.tmin,
      tmax: day.tmax,
      pop: day.pop,
      source: '중기예보' as const,
      issuedAt: bundle.issuedAt,
      tempZone: bundle.tempZone,
    }];
  });
}

function toHourly(hours: ShortHour[]): HourlyWeather[] {
  return hours.flatMap((hour) => {
    const visual = skyLabel(hour.sky, hour.pty);
    const pcp = meaningfulAmount(hour.pcp, ['강수없음']);
    const sno = meaningfulAmount(hour.sno, ['적설없음']);
    if (!visual && hour.tmp === null && hour.pop === null && hour.reh === null && hour.wsd === null && !pcp && !sno) return [];
    return [{
      time: hour.time,
      icon: visual?.icon ?? null,
      label: visual?.label ?? null,
      temp: hour.tmp,
      pop: hour.pop,
      pcp,
      sno,
      reh: hour.reh,
      wsd: hour.wsd,
    }];
  });
}

function buildAdvisories(hours: ShortHour[], daily: DailyWeather | null): WeatherAdvisory[] {
  const advisories: WeatherAdvisory[] = [];
  const rainHour = hours.some((hour) => hour.pty === 1 || hour.pty === 4 || meaningfulAmount(hour.pcp, ['강수없음']));
  const snowHour = hours.some((hour) => hour.pty === 2 || hour.pty === 3 || meaningfulAmount(hour.sno, ['적설없음']));
  const pop = daily?.pop;
  const label = daily?.label ?? '';
  if (rainHour || (pop !== null && pop !== undefined && pop >= 60) || label.includes('비') || label.includes('소나기')) {
    advisories.push({
      code: 'rain',
      label: '강수',
      detail: pop !== null && pop !== undefined ? `강수확률 ${pop}% 예보가 있습니다.` : '비 또는 소나기 예보가 있습니다.',
    });
  }
  if (snowHour || label.includes('눈')) {
    advisories.push({ code: 'snow', label: '강설', detail: '눈 또는 진눈깨비 예보가 있습니다.' });
  }
  const temps = hours.map((hour) => hour.tmp).filter((value): value is number => value !== null);
  const low = daily?.tmin ?? (temps.length > 0 ? Math.min(...temps) : null);
  if (low !== null && low <= 0) {
    advisories.push({ code: 'cold', label: '저온', detail: `최저기온 ${low}°C 예보가 있습니다.` });
  }
  const winds = hours.map((hour) => hour.wsd).filter((value): value is number => value !== null);
  const peak = winds.length > 0 ? Math.max(...winds) : null;
  if (peak !== null && peak >= 10) {
    advisories.push({ code: 'wind', label: '강풍', detail: `풍속 ${peak}m/s 예보가 있습니다.` });
  }
  return advisories;
}

async function forecastForArea(area: ForecastArea): Promise<{ short: ShortBundle | null; mid: MidBundle | null; days: DailyWeather[] }> {
  const [short, mid] = await Promise.all([loadShort(area.nx, area.ny), loadMid(area)]);
  const shortDays = short ? summarizeShort(short.hours, short.issuedAt, area) : [];
  const covered = new Set(shortDays.map((day) => day.date));
  const midDays = mid ? midToDaily(mid, area).filter((day) => !covered.has(day.date)) : [];
  return { short, mid, days: [...shortDays, ...midDays] };
}

function emptyPublic(reason: string | null, unmatched: string[] = []): PublicWeatherResponse {
  return { available: false, reason, source: WEATHER_SOURCE_LABEL, fetchedAt: null, days: [], unmatched };
}

export async function getPublicWeather(regionInputs: string[], from: string, to: string): Promise<PublicWeatherResponse> {
  if (!isKmaConfigured()) return emptyPublic('기상청 API 인증키가 설정되지 않았습니다.');
  const today = getKoreaTodayKey();
  const { areas, unmatched } = resolveForecastAreas(regionInputs);
  if (areas.length === 0) return emptyPublic(unmatched.length > 0 ? '예보 지점을 찾지 못했습니다.' : null, unmatched);

  lastProblem = null;
  const collected: DailyWeather[] = [];
  await Promise.all(areas.map(async (area) => {
    const forecast = await forecastForArea(area);
    for (const day of forecast.days) {
      if (day.date < today || day.date < from || day.date > to) continue;
      if (day.tmin === null && day.tmax === null && day.pop === null && !day.label) continue;
      collected.push(day);
    }
  }));

  if (collected.length === 0) {
    return emptyPublic(lastProblem ?? '예보 기간에 해당하는 날씨 데이터가 없습니다.', unmatched);
  }
  return {
    available: true,
    reason: null,
    source: WEATHER_SOURCE_LABEL,
    fetchedAt: new Date().toISOString(),
    days: collected,
    unmatched,
  };
}

export async function getAdminWeather(points: { date: string; region: string }[]): Promise<AdminWeatherResponse> {
  if (!isKmaConfigured()) {
    return { available: false, reason: '기상청 API 인증키가 설정되지 않았습니다.', source: WEATHER_SOURCE_LABEL, fetchedAt: null, points: [] };
  }
  const today = getKoreaTodayKey();
  const limit = addDays(today, 10);
  const { areas } = resolveForecastAreas(points.map((point) => point.region));
  const byRequest = new Map(areas.map((area) => [area.requested, area]));
  const uniqueAreas = [...new Map(areas.map((area) => [`${area.nx}:${area.ny}:${area.landId}:${area.tempId}`, area])).values()];
  const forecasts = new Map<string, Awaited<ReturnType<typeof forecastForArea>>>();
  await Promise.all(uniqueAreas.map(async (area) => {
    forecasts.set(`${area.nx}:${area.ny}:${area.landId}:${area.tempId}`, await forecastForArea(area));
  }));

  const result: AdminWeatherPoint[] = points.map((point) => {
    const area = byRequest.get(point.region.trim());
    if (!area) {
      return { requested: point.region, region: null, date: point.date, issuedAt: null, daily: null, hours: [], advisories: [], note: '이 지역의 예보 지점을 찾지 못했습니다.' };
    }
    if (point.date < today) {
      return { requested: point.region, region: area.region, date: point.date, issuedAt: null, daily: null, hours: [], advisories: [], note: '예보 기간이 지난 날짜입니다.' };
    }
    if (point.date > limit) {
      return { requested: point.region, region: area.region, date: point.date, issuedAt: null, daily: null, hours: [], advisories: [], note: '중기예보 기간을 벗어난 날짜입니다.' };
    }
    const forecast = forecasts.get(`${area.nx}:${area.ny}:${area.landId}:${area.tempId}`);
    const daily = forecast?.days.find((day) => day.date === point.date && day.requested === area.requested) ?? null;
    const hours = forecast?.short ? toHourly(forecast.short.hours.filter((hour) => hour.date === point.date)) : [];
    if (!daily && hours.length === 0) {
      return { requested: point.region, region: area.region, date: point.date, issuedAt: null, daily: null, hours: [], advisories: [], note: '이 날짜의 예보 데이터가 없습니다.' };
    }
    return {
      requested: point.region,
      region: area.region,
      date: point.date,
      issuedAt: daily?.issuedAt ?? forecast?.short?.issuedAt ?? null,
      daily,
      hours,
      advisories: buildAdvisories(forecast?.short?.hours.filter((hour) => hour.date === point.date) ?? [], daily),
      note: hours.length === 0 ? '시간별 예보는 단기예보 기간에만 제공됩니다.' : null,
    };
  });

  const anyData = result.some((point) => point.daily || point.hours.length > 0);
  const explained = result.some((point) => point.note);
  return {
    available: anyData,
    reason: anyData || explained ? null : lastProblem ?? '예보 데이터를 불러오지 못했습니다.',
    source: WEATHER_SOURCE_LABEL,
    fetchedAt: anyData ? new Date().toISOString() : null,
    points: result,
  };
}
