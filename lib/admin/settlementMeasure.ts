import { roundQuantity } from './billingMath';

export type Formula = 'lane' | 'cross' | 'rect' | 'flexible' | 'symbol' | 'count' | 'direct' | 'areaOnly' | 'lump';

export interface CatalogItem {
  name: string;
  formula: Formula;
  details: string[];
}

export const CATALOG: CatalogItem[] = [
  { name: '차선', formula: 'lane', details: ['백색', '황색', '청색', '기타 색상'] },
  { name: '정지선', formula: 'rect', details: ['백색', '황색', '기타 색상'] },
  { name: '횡단보도', formula: 'cross', details: ['백색', '황색', '기타 색상'] },
  { name: '방지턱', formula: 'flexible', details: ['방지턱 도색', '기타'] },
  { name: '기호', formula: 'symbol', details: ['직진', '좌회전', '우회전', '직좌', '직우', '직진양방향', '유턴', '횡단보도 예고', '고원식 표시', '자전거', '장애인 표시', '기타'] },
  { name: '문자', formula: 'symbol', details: ['어린이보호구역', '천천히', '기점', '종점', '속도제한 숫자', '기타 문자'] },
  { name: '미끄럼방지', formula: 'flexible', details: ['MMA', '기타 미끄럼방지재'] },
  { name: '시설물설치', formula: 'count', details: ['카스토퍼', '노면등', '표지병', '탄력봉', '볼라드', '안전표지판', '반사경', '조립식 방지턱', '기타'] },
  { name: '주차장 도색', formula: 'rect', details: ['일반', '장애인', '경차', '전기차', '가족배려', '기타'] },
  { name: '기존 도색 제거', formula: 'rect', details: ['차선 제거', '문자·기호 제거', '흑색 덧칠', '기타'] },
  { name: '기타 작업', formula: 'direct', details: ['직접 입력'] },
];

export const METHODS = ['융착식', '수용성', '상온형(MMA)', '미끄럼방지', '시설물설치', '기존 도색 제거', '기타'];
const LEGACY_METHODS = ['페인트', '탄력봉', '카스토퍼', '시설물'];

export const COUNT_UNITS = ['대', '개', '개소', '식'];

export function isCountUnit(unit: string) {
  return COUNT_UNITS.includes(unit);
}

/** 새 행의 기본 단위입니다. 저장된 행의 단위는 바꾸지 않습니다. */
export function defaultUnit(category: string) {
  if (category === '주차장 도색') return '대';
  if (category === '시설물설치') return '개';
  return '㎡';
}

export const LANE_WIDTHS = ['0.1', '0.15', '0.3'];
export const CROSS_WIDTHS = ['0.3', '0.45'];

const LEGACY: Array<[RegExp, string, string]> = [
  [/백색차선$/, '차선', '백색'],
  [/황색차선$/, '차선', '황색'],
  [/청색차선$/, '차선', '청색'],
  [/횡단보도$/, '횡단보도', '백색'],
  [/정지선$/, '정지선', '백색'],
  [/방지턱$/, '방지턱', '방지턱 도색'],
];

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;

function numberOf(value: string): number {
  const amount = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : 0;
}

export function formatMeter(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(Math.round(value * 1000) / 1000);
}

export function metersFromMillimeters(millimeters: string): string {
  return formatMeter(numberOf(millimeters) / 1000);
}

/** 길이(m) × 폭(m) × 개수. 소수점 셋째 자리에서 반올림합니다. */
export function rectArea(lengthM: string, widthM: string, count: string): number {
  return roundQuantity(numberOf(lengthM) * numberOf(widthM) * numberOf(count));
}

export function symbolArea(eachArea: string, count: string): number {
  return roundQuantity(numberOf(eachArea) * numberOf(count));
}

export function catalogItem(name: string): CatalogItem | undefined {
  return CATALOG.find((item) => item.name === name);
}

export function widthChoices(formula: Formula): string[] {
  if (formula === 'lane') return LANE_WIDTHS;
  if (formula === 'cross') return CROSS_WIDTHS;
  return [];
}

export interface Dimensions {
  lengthM: string;
  widthM: string;
  count: string;
  fromMillimeters: boolean;
}

/** mm 규격을 m 규격보다 먼저 읽습니다. 저장된 수량은 바꾸지 않습니다. */
export function parseLooseSpec(spec: string): Dimensions | null {
  const normal = spec.replace(/\s/g, '').replace(/[xX*]/g, '×');
  const strict = parseDimensions(normal);
  if (strict) return strict;
  const plain = normal.match(new RegExp(`^${NUMBER}×${NUMBER}×${NUMBER}$`));
  if (!plain) return null;
  return { lengthM: plain[1], widthM: plain[2], count: plain[3], fromMillimeters: false };
}

export function parseDimensions(spec: string): Dimensions | null {
  const millimeters = spec.match(new RegExp(`^${NUMBER}m×${NUMBER}mm×${NUMBER}$`));
  if (millimeters) {
    return { lengthM: millimeters[1], widthM: metersFromMillimeters(millimeters[2]), count: millimeters[3], fromMillimeters: true };
  }
  const meters = spec.match(new RegExp(`^${NUMBER}m×${NUMBER}m×${NUMBER}$`));
  if (meters) return { lengthM: meters[1], widthM: meters[2], count: meters[3], fromMillimeters: false };
  return null;
}

export function parseEach(spec: string): { eachArea: string; count: string } | null {
  const matched = spec.match(new RegExp(`^개당 ${NUMBER}(?:㎡|m²|m2)×${NUMBER}$`));
  if (!matched) return null;
  return { eachArea: matched[1], count: matched[2] };
}

export function parseDirectArea(spec: string): string | null {
  const matched = spec.match(new RegExp(`^면적 ${NUMBER}(?:㎡|m²|m2)$`));
  return matched ? matched[1] : null;
}

export function parseCount(spec: string): string | null {
  const matched = spec.match(new RegExp(`^개수 ${NUMBER}$`));
  return matched ? matched[1] : null;
}

export function splitMethod(workItem: string, extra: string[] = []): { method: string; rest: string } {
  const text = workItem.trim();
  const names = [...METHODS, ...LEGACY_METHODS, ...extra].filter(Boolean).sort((left, right) => right.length - left.length);
  const found = names.find((name) => text === name || text.startsWith(`${name} `));
  if (!found) return { method: '', rest: text };
  const rest = text.slice(found.length).trim();
  const startsAsItem = CATALOG.some((item) => text === item.name || text.startsWith(`${item.name} `));
  const restIsItem = CATALOG.some((item) => rest === item.name || rest.startsWith(`${item.name} `)) || LEGACY.some(([pattern]) => pattern.test(rest));
  if (!rest) return CATALOG.some((item) => item.name === found) ? { method: '', rest: text } : { method: found, rest: '' };
  if (startsAsItem && !restIsItem) return { method: '', rest: text };
  return { method: found, rest };
}

export interface InterpretedLine {
  method: string;
  category: string;
  detail: string;
  formula: Formula;
  directArea: boolean;
  lengthM: string;
  widthM: string;
  count: string;
  eachArea: string;
  areaText: string;
  known: boolean;
}

export function interpretLine(workItem: string, spec: string, methods: string[] = [], customCategories: string[] = []): InterpretedLine {
  const split = splitMethod(workItem, methods);
  const rest = split.rest;
  let category = rest;
  let detail = '';
  let known = false;
  const catalog = CATALOG.find((item) => rest === item.name || rest.startsWith(`${item.name} `));
  const custom = customCategories.filter(Boolean).sort((a, b) => b.length - a.length).find((item) => rest === item || rest.startsWith(`${item} `));
  if (catalog) {
    category = catalog.name;
    detail = rest.slice(catalog.name.length).trim();
    known = catalog.details.includes(detail) || detail === '';
  } else if (custom) {
    category = custom;
    detail = rest.slice(custom.length).trim();
    known = true;
  } else {
    const legacy = LEGACY.find(([pattern]) => pattern.test(rest));
    if (legacy) {
      category = legacy[1];
      detail = legacy[2];
      known = true;
    }
  }
  const formula = catalogItem(category)?.formula ?? 'direct';
  const dimensions = parseDimensions(spec);
  const each = parseEach(spec);
  const direct = parseDirectArea(spec);
  const count = parseCount(spec);
  const base: InterpretedLine = {
    method: split.method,
    category,
    detail,
    formula: known || catalog ? formula : 'direct',
    directArea: false,
    lengthM: '',
    widthM: '',
    count: '',
    eachArea: '',
    areaText: '',
    known: known || Boolean(catalog),
  };
  if (direct) return { ...base, formula: 'areaOnly', directArea: true, areaText: direct };
  if (each) return { ...base, formula: base.known && base.formula !== 'direct' ? base.formula : 'symbol', eachArea: each.eachArea, count: each.count };
  if (count && (base.formula === 'count' || !base.known)) return { ...base, formula: 'count', count };
  if (dimensions && (base.formula === 'lane' || base.formula === 'cross' || base.formula === 'rect' || base.formula === 'flexible' || !base.known)) {
    return {
      ...base,
      formula: base.known ? base.formula : 'rect',
      lengthM: dimensions.lengthM,
      widthM: dimensions.widthM,
      count: dimensions.count,
    };
  }
  return base;
}

export function measuredSpec(input: { formula: Formula; directArea: boolean; lengthM: string; widthM: string; count: string; eachArea: string; areaText: string; spec: string; unit?: string }): string {
  if (input.unit && isCountUnit(input.unit)) return input.spec;
  if (input.directArea || input.formula === 'areaOnly') return input.areaText ? `면적 ${input.areaText}m2` : '';
  if (input.formula === 'symbol') return `개당 ${input.eachArea || '0'}m2×${input.count || '0'}`;
  if (input.formula === 'count') return `개수 ${input.count || '0'}`;
  if (input.formula === 'lump') return '';
  if (input.formula === 'direct') return input.spec;
  return `${input.lengthM || '0'}m×${input.widthM || '0'}m×${input.count || '0'}`;
}

export function measuredQuantity(input: { formula: Formula; directArea: boolean; lengthM: string; widthM: string; count: string; eachArea: string; areaText: string; unit?: string }): number | null {
  if (input.unit && isCountUnit(input.unit)) return null;
  if (input.formula === 'symbol' && !input.directArea) return symbolArea(input.eachArea, input.count);
  if (input.formula === 'areaOnly' || input.directArea) return roundQuantity(numberOf(input.areaText));
  if (input.formula === 'count') return roundQuantity(numberOf(input.count));
  if (input.formula === 'lump') return 1;
  if (input.formula === 'direct') return null;
  return rectArea(input.lengthM, input.widthM, input.count);
}

export function displaySpec(input: { formula: Formula; directArea: boolean; lengthM: string; widthM: string; count: string; eachArea: string; areaText: string; spec: string; specLocked: boolean }): string {
  if (!input.specLocked) return measuredSpec(input);
  const dimensions = parseDimensions(input.spec);
  if (dimensions?.fromMillimeters) return `${dimensions.lengthM}m×${dimensions.widthM}m×${dimensions.count}`;
  return input.spec;
}
