import { extractSiGunGu } from '@/lib/schedule/utils';
import { latLonToGrid } from './grid';
import points from './region-points.json';

export interface ForecastArea {
  requested: string;
  region: string;
  province: string;
  nx: number;
  ny: number;
  landId: string | null;
  tempId: string | null;
  tempZone: string | null;
}

interface RegionPoint {
  sido: string;
  name: string;
  lat: number;
  lng: number;
}

const TEMP_ZONE_LABEL: Record<string, string> = {
  '11B10101': '서울',
  '11B20201': '인천',
  '11B20601': '수원',
  '11B20305': '파주',
  '11D10301': '춘천',
  '11D10401': '원주',
  '11D20501': '강릉',
  '11C20401': '대전',
  '11C20101': '서산',
  '11C20404': '세종',
  '11C10301': '청주',
  '11G00201': '제주',
  '11G00401': '서귀포',
  '11F20501': '광주',
  '21F20801': '목포',
  '11F20401': '여수',
  '11F10201': '전주',
  '21F10501': '군산',
  '11H20201': '부산',
  '11H20101': '울산',
  '11H20301': '창원',
  '11H10701': '대구',
  '11H10501': '안동',
  '11H10201': '포항',
};

function provinceKey(sido: string): string {
  const value = sido.replace(/\s/g, '');
  if (value.startsWith('서울')) return '서울';
  if (value.startsWith('부산')) return '부산';
  if (value.startsWith('대구')) return '대구';
  if (value.startsWith('인천')) return '인천';
  if (value.startsWith('광주')) return '광주';
  if (value.startsWith('대전')) return '대전';
  if (value.startsWith('울산')) return '울산';
  if (value.startsWith('세종')) return '세종';
  if (value.startsWith('경기')) return '경기';
  if (value.startsWith('강원')) return '강원';
  if (value.startsWith('충북') || value.startsWith('충청북')) return '충북';
  if (value.startsWith('충남') || value.startsWith('충청남')) return '충남';
  if (value.startsWith('전북') || value.startsWith('전라북')) return '전북';
  if (value.startsWith('전남') || value.startsWith('전라남')) return '전남';
  if (value.startsWith('경북') || value.startsWith('경상북')) return '경북';
  if (value.startsWith('경남') || value.startsWith('경상남')) return '경남';
  if (value.startsWith('제주')) return '제주';
  return value;
}

function midTargets(province: string, name: string): { landId: string; tempId: string } | null {
  const city = name.split(' ')[0];
  switch (province) {
    case '서울':
      return { landId: '11B00000', tempId: '11B10101' };
    case '인천':
      return { landId: '11B00000', tempId: '11B20201' };
    case '경기': {
      const north = ['파주시', '고양시', '의정부시', '양주시', '동두천시', '포천시', '연천군', '가평군', '남양주시', '구리시'];
      return { landId: '11B00000', tempId: north.some((item) => name.startsWith(item)) ? '11B20305' : '11B20601' };
    }
    case '강원': {
      const east = ['강릉시', '동해시', '속초시', '삼척시', '태백시', '고성군', '양양군'];
      if (east.includes(city)) return { landId: '11D20000', tempId: '11D20501' };
      const south = ['원주시', '영월군', '정선군', '평창군'];
      return { landId: '11D10000', tempId: south.includes(city) ? '11D10401' : '11D10301' };
    }
    case '대전':
      return { landId: '11C20000', tempId: '11C20401' };
    case '세종':
      return { landId: '11C20000', tempId: '11C20404' };
    case '충남': {
      const west = ['서산시', '태안군', '당진시', '보령시', '서천군', '홍성군'];
      return { landId: '11C20000', tempId: west.includes(city) ? '11C20101' : '11C20401' };
    }
    case '충북':
      return { landId: '11C10000', tempId: '11C10301' };
    case '광주':
      return { landId: '11F20000', tempId: '11F20501' };
    case '전남': {
      const west = ['목포시', '신안군', '무안군', '영암군', '함평군'];
      const east = ['여수시', '순천시', '광양시', '고흥군'];
      const tempId = west.includes(city) ? '21F20801' : east.includes(city) ? '11F20401' : '11F20501';
      return { landId: '11F20000', tempId };
    }
    case '전북': {
      const west = ['군산시', '김제시', '부안군', '고창군'];
      return { landId: '11F10000', tempId: west.includes(city) ? '21F10501' : '11F10201' };
    }
    case '대구':
      return { landId: '11H10000', tempId: '11H10701' };
    case '경북': {
      const east = ['포항시', '경주시', '영덕군', '울진군', '울릉군'];
      const north = ['안동시', '영주시', '문경시', '상주시', '예천군', '봉화군', '영양군', '청송군', '의성군'];
      const tempId = east.includes(city) ? '11H10201' : north.includes(city) ? '11H10501' : '11H10701';
      return { landId: '11H10000', tempId };
    }
    case '부산':
      return { landId: '11H20000', tempId: '11H20201' };
    case '울산':
      return { landId: '11H20000', tempId: '11H20101' };
    case '경남':
      return { landId: '11H20000', tempId: '11H20301' };
    case '제주':
      return { landId: '11G00000', tempId: name.startsWith('서귀포') ? '11G00401' : '11G00201' };
    default:
      return null;
  }
}

const indexed = (points as RegionPoint[]).map((point) => {
  const grid = latLonToGrid(point.lat, point.lng);
  return {
    ...point,
    province: provinceKey(point.sido),
    nx: grid.nx,
    ny: grid.ny,
  };
});

const byName = new Map<string, typeof indexed>();
for (const point of indexed) {
  const list = byName.get(point.name) ?? [];
  list.push(point);
  byName.set(point.name, list);
}

export function resolveForecastArea(raw: string): ForecastArea | null {
  const extracted = extractSiGunGu(raw) ?? raw.trim().replace(/\s+/g, ' ');
  const tokens = extracted.split(' ').filter(Boolean);
  if (tokens.length === 0) return null;

  const province = provinceKey(tokens[0]);
  const hasProvince = province !== tokens[0] || ['서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'].includes(province);
  const nameTokens = hasProvince ? tokens.slice(1) : tokens;
  const name = nameTokens.join(' ');
  if (!name) return null;

  let matches = byName.get(name) ?? [];
  if (matches.length === 0 && nameTokens.length >= 2) {
    matches = byName.get(nameTokens.slice(-2).join(' ')) ?? byName.get(nameTokens[nameTokens.length - 1]) ?? [];
  }
  if (hasProvince) {
    const filtered = matches.filter((point) => point.province === province);
    if (filtered.length > 0) matches = filtered;
  }
  if (matches.length !== 1) return null;

  const point = matches[0];
  const mid = midTargets(point.province, point.name);
  return {
    requested: raw.trim(),
    region: `${point.sido} ${point.name}`,
    province: point.province,
    nx: point.nx,
    ny: point.ny,
    landId: mid?.landId ?? null,
    tempId: mid?.tempId ?? null,
    tempZone: mid ? TEMP_ZONE_LABEL[mid.tempId] ?? null : null,
  };
}

export function resolveForecastAreas(inputs: string[]): { areas: ForecastArea[]; unmatched: string[] } {
  const areas: ForecastArea[] = [];
  const unmatched: string[] = [];
  const seen = new Set<string>();
  for (const input of inputs) {
    const key = input.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const area = resolveForecastArea(key);
    if (!area) unmatched.push(key);
    else areas.push(area);
  }
  return { areas, unmatched };
}
