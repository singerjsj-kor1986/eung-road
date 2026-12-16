import { roundQuantity } from './billingMath';

export type MeasureMode = 'lane' | 'area' | 'symbol' | 'direct' | 'lump';

export interface MeasureInput {
  mode: MeasureMode;
  lengthM: string;
  widthMm: string;
  widthM: string;
  heightM: string;
  count: string;
  eachArea: string;
  directArea: string;
}

function numberOf(value: string): number {
  const amount = Number(value.replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : 0;
}

/** 차선은 길이(m) × 폭(mm) ÷ 1,000 × 개수입니다. */
export function laneArea(lengthM: string, widthMm: string, count: string): number {
  return roundQuantity(numberOf(lengthM) * numberOf(widthMm) / 1000 * numberOf(count));
}

/** 면적형은 가로(m) × 세로(m) × 개수입니다. */
export function rectangleArea(widthM: string, heightM: string, count: string): number {
  return roundQuantity(numberOf(widthM) * numberOf(heightM) * numberOf(count));
}

export function symbolArea(eachArea: string, count: string): number {
  return roundQuantity(numberOf(eachArea) * numberOf(count));
}

export function measuredQuantity(input: MeasureInput, symbolDirect: boolean): number | null {
  if (input.mode === 'lane') return laneArea(input.lengthM, input.widthMm, input.count);
  if (input.mode === 'area') return rectangleArea(input.widthM, input.heightM, input.count);
  if (input.mode === 'symbol') return symbolDirect ? roundQuantity(numberOf(input.directArea)) : symbolArea(input.eachArea, input.count);
  return null;
}

export function measuredSpec(input: MeasureInput, symbolDirect: boolean): string {
  if (input.mode === 'lane') return `${input.lengthM || '0'}m×${input.widthMm || '0'}mm×${input.count || '0'}`;
  if (input.mode === 'area') return `${input.widthM || '0'}m×${input.heightM || '0'}m×${input.count || '0'}`;
  if (input.mode === 'symbol' && symbolDirect) return input.directArea ? `면적 ${input.directArea}m2` : '';
  if (input.mode === 'symbol') return `개당 ${input.eachArea || '0'}m2×${input.count || '0'}`;
  return '';
}

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;

/** 저장된 규격에서 산출 근거를 되돌립니다. 맞지 않는 규격은 기존 수량을 유지하도록 null입니다. */
export function measureFromSpec(spec: string): { measure: MeasureInput; symbolDirect: boolean } | null {
  const lane = spec.match(new RegExp(`^${NUMBER}m×${NUMBER}mm×${NUMBER}$`));
  if (lane) {
    return { symbolDirect: false, measure: { mode: 'lane', lengthM: lane[1], widthMm: lane[2], widthM: '', heightM: '', count: lane[3], eachArea: '', directArea: '' } };
  }
  const area = spec.match(new RegExp(`^${NUMBER}m×${NUMBER}m×${NUMBER}$`));
  if (area) {
    return { symbolDirect: false, measure: { mode: 'area', lengthM: '', widthMm: '', widthM: area[1], heightM: area[2], count: area[3], eachArea: '', directArea: '' } };
  }
  const each = spec.match(new RegExp(`^개당 ${NUMBER}(?:㎡|m²|m2)×${NUMBER}$`));
  if (each) {
    return { symbolDirect: false, measure: { mode: 'symbol', lengthM: '', widthMm: '', widthM: '', heightM: '', count: each[2], eachArea: each[1], directArea: '' } };
  }
  const direct = spec.match(new RegExp(`^면적 ${NUMBER}(?:㎡|m²|m2)$`));
  if (direct) {
    return { symbolDirect: true, measure: { mode: 'symbol', lengthM: '', widthMm: '', widthM: '', heightM: '', count: '1', eachArea: '', directArea: direct[1] } };
  }
  return null;
}
