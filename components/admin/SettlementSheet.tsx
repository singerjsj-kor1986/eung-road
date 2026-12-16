'use client';

import { KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatWon, lineAmount, settlementMoney, truncationAdjustment, SettlementKind, VatMode } from '@/lib/admin/billingMath';
import {
  CATALOG,
  METHODS,
  catalogItem,
  defaultUnit,
  displaySpec,
  Formula,
  interpretLine,
  isCountUnit,
  measuredQuantity,
  measuredSpec,
  parseEach,
  parseLooseSpec,
  widthChoices,
} from '@/lib/admin/settlementMeasure';

interface Draft {
  category: string;
  detail: string;
  customCategory: boolean;
  customDetail: boolean;
  customMethod: boolean;
  workItem: string;
  methodLabel: string;
  itemLocked: boolean;
  spec: string;
  specLocked: boolean;
  unit: string;
  quantity: string;
  quantityLocked: boolean;
  unitPrice: string;
  note: string;
  noteOpen: boolean;
  kind: SettlementKind;
  formula: Formula;
  directArea: boolean;
  lengthM: string;
  widthM: string;
  count: string;
  eachArea: string;
  areaText: string;
  touched: boolean;
}

interface ItemMemory {
  widthM: string;
  eachArea: string;
  unit: string;
  unitPrice: string;
}

interface MemoryFile {
  unitPrice: string;
  categories: string[];
  details: Record<string, string[]>;
  methods: string[];
  items: Record<string, ItemMemory>;
}

const MEMORY_KEY = 'eung-settlement-entry-v2';
const UNITS = ['㎡', '개', '개소', '대'];
const fieldClass = 'h-10 w-full min-w-0 rounded border border-[#E2E8F0] bg-white px-2 text-sm';
const compactClass = 'h-[30px] min-w-0 rounded border border-[#E2E8F0] bg-white px-1.5 text-[13px]! leading-none';
const COLS = 'grid-cols-[minmax(8rem,13fr)_minmax(7.5rem,13fr)_minmax(8.25rem,14fr)_minmax(22rem,36fr)_minmax(7.5rem,11fr)_minmax(5rem,8fr)_minmax(6rem,9fr)_1.75rem]';

const emptyMemory = (): MemoryFile => ({ unitPrice: '', categories: [], details: {}, methods: [], items: {} });

function readMemory(): MemoryFile {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(MEMORY_KEY) ?? '{}') as Partial<MemoryFile>;
    const legacy = JSON.parse(window.localStorage.getItem('eung-settlement-entry') ?? '{}') as { unitPrice?: string };
    return {
      unitPrice: parsed.unitPrice || legacy.unitPrice || '',
      categories: parsed.categories ?? [],
      details: parsed.details ?? {},
      methods: parsed.methods ?? [],
      items: parsed.items ?? {},
    };
  } catch {
    return emptyMemory();
  }
}

function digits(value: string) {
  return value.replace(/[^0-9.]/g, '');
}

function moneyText(value: string) {
  const amount = value.replace(/,/g, '');
  if (!amount || amount === '-') return amount;
  const number = Number(amount);
  return Number.isFinite(number) ? new Intl.NumberFormat('ko-KR').format(number) : value;
}

function newLine(methodLabel: string, memory: MemoryFile): Draft {
  const remembered = memory.items['차선/백색'];
  return {
    category: '차선',
    detail: '백색',
    customCategory: false,
    customDetail: false,
    customMethod: false,
    workItem: '',
    methodLabel,
    itemLocked: false,
    spec: '',
    specLocked: false,
    unit: remembered?.unit || '㎡',
    quantity: '',
    quantityLocked: false,
    unitPrice: remembered?.unitPrice || '',
    note: '',
    noteOpen: false,
    kind: 'billable',
    formula: 'lane',
    directArea: false,
    lengthM: '',
    widthM: remembered?.widthM || '0.15',
    count: '1',
    eachArea: '',
    areaText: '',
    touched: false,
  };
}

function fromStored(line: { kind?: SettlementKind; workItem: string; spec: string; unit: string; quantity: number; unitPrice: number; note?: string }, methods: string[], categories: string[]): Draft {
  const read = interpretLine(line.workItem, line.spec ?? '', methods, categories);
  return {
    ...read,
    customCategory: false,
    customDetail: false,
    customMethod: false,
    workItem: line.workItem,
    methodLabel: read.method,
    itemLocked: true,
    spec: line.spec ?? '',
    specLocked: true,
    unit: line.unit === 'm2' || line.unit === 'm²' ? '㎡' : (line.unit || '㎡'),
    quantity: String(line.quantity),
    quantityLocked: true,
    unitPrice: String(line.unitPrice),
    note: line.note ?? '',
    noteOpen: false,
    kind: line.kind === 'reference' || line.kind === 'lump' ? line.kind : 'billable',
    count: read.count || (read.formula === 'count' ? String(line.quantity) : ''),
    touched: true,
  };
}

function recalculate(line: Draft): Draft {
  const quantity = measuredQuantity(line);
  return {
    ...line,
    touched: true,
    quantityLocked: false,
    specLocked: false,
    quantity: quantity === null ? line.quantity : String(quantity),
    spec: measuredSpec(line),
  };
}

function methodsOf(jobMethods: string[], current: string, memory: MemoryFile) {
  return [...new Set([...METHODS, ...jobMethods, ...memory.methods, current].filter(Boolean))];
}

function categoriesOf(memory: MemoryFile) {
  return [...CATALOG.map((item) => item.name), ...memory.categories.filter((item) => !CATALOG.some((catalog) => catalog.name === item))];
}

function detailsOf(category: string, memory: MemoryFile) {
  const builtin = catalogItem(category)?.details ?? [];
  return [...builtin, ...(memory.details[category] ?? []).filter((item) => !builtin.includes(item))];
}

function composeWorkItem(line: Draft) {
  if (line.itemLocked) return line.workItem;
  if (line.kind === 'lump') return [line.methodLabel.trim(), '일괄 계약금액'].filter(Boolean).join(' ');
  return [line.methodLabel.trim(), line.category.trim(), line.detail.trim()].filter(Boolean).join(' ');
}

function linePayload(line: Draft) {
  const measured = line.quantityLocked ? null : measuredQuantity(line);
  return {
    kind: line.kind,
    workItem: composeWorkItem(line),
    spec: line.specLocked || isCountUnit(line.unit) ? line.spec : measuredSpec(line),
    unit: line.unit,
    note: line.note,
    quantity: Number((measured === null ? line.quantity : String(measured)).replace(/,/g, '')) || 0,
    unitPrice: Number(line.unitPrice.replace(/,/g, '')) || 0,
  };
}

export default function SettlementSheet({ jobId, onBack, onChanged }: { jobId: string; onBack: () => void; onChanged: () => void }) {
  const [lines, setLines] = useState<Draft[]>([]);
  const [vatMode, setVatMode] = useState<VatMode>('exclusive');
  const [memo, setMemo] = useState('');
  const [adjustment, setAdjustment] = useState('0');
  const [truncation, setTruncation] = useState(0);
  const [truncationUnit, setTruncationUnit] = useState('10');
  const [jobName, setJobName] = useState('');
  const [jobMethods, setJobMethods] = useState<string[]>([]);
  const [memory, setMemory] = useState<MemoryFile>(emptyMemory());
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [needsReason, setNeedsReason] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');
  const [menuIndex, setMenuIndex] = useState<number | null>(null);
  const [mobileIndex, setMobileIndex] = useState<number | null>(null);
  const [ready, setReady] = useState(false);

  const persist = (next: MemoryFile) => {
    setMemory(next);
    try {
      window.localStorage.setItem(MEMORY_KEY, JSON.stringify(next));
    } catch {
      // 브라우저 저장이 거절되어도 이번 화면의 입력은 유지합니다.
    }
  };

  useEffect(() => {
    const stored = readMemory();
    setMemory(stored);
    let active = true;
    fetch(`/api/admin/billing?job=${jobId}`).then((response) => response.json()).then((data) => {
      if (!active) return;
      const loadedMethods = (data.job?.workMethods ?? []).filter(Boolean) as string[];
      setJobName(data.job?.siteName ?? '');
      setJobMethods(loadedMethods);
      setVatMode(data.settlement?.vatMode ?? 'exclusive');
      setMemo(data.settlement?.memo ?? '');
      setAdjustment(String(data.settlement?.adjustment ?? 0));
      setTruncation(0);
      setUpdatedAt(data.settlement?.updatedAt ?? '');
      setNeedsReason(data.settlement?.state === 'confirmed' || Boolean(data.invoice) || (data.payments ?? []).some((item: { cancelledAt?: string | null }) => !item.cancelledAt));
      const loaded = (data.settlement?.lines ?? []).map((line: { kind?: SettlementKind; workItem: string; spec: string; unit: string; quantity: number; unitPrice: number; note?: string }) => fromStored(line, loadedMethods, stored.categories));
      setLines(loaded.length ? loaded : [newLine(loadedMethods[0] || '융착식', stored)]);
      setReady(true);
    }).catch(() => {
      if (active) setMessage('정산을 불러오지 못했습니다.');
    });
    return () => {
      active = false;
    };
  }, [jobId]);

  const priced = useMemo(() => lines.map((line) => ({
    kind: line.kind,
    quantity: Number(line.quantity.replace(/,/g, '')) || 0,
    unitPrice: Number(line.unitPrice.replace(/,/g, '')) || 0,
  })), [lines]);
  const manualAdjustment = Number(adjustment.replace(/,/g, '')) || 0;
  const money = settlementMoney(priced, vatMode, manualAdjustment + truncation);

  const update = (index: number, patch: Partial<Draft>, measure = false) => {
    setLines((current) => current.map((line, lineIndex) => {
      if (lineIndex !== index) return line;
      const next = { ...line, ...patch, touched: true };
      if (patch.category && patch.category !== line.category) {
        next.formula = catalogItem(patch.category)?.formula ?? 'direct';
        next.itemLocked = false;
        next.directArea = false;
        next.customDetail = false;
        if (!line.itemLocked) {
          next.unit = line.kind === 'lump' ? '식' : defaultUnit(patch.category);
          next.quantityLocked = true;
          next.specLocked = true;
        }
      }
      if (patch.unit !== undefined && patch.unit !== line.unit) {
        next.directArea = false;
        next.quantityLocked = true;
        next.specLocked = true;
      }
      if (patch.methodLabel !== undefined && patch.methodLabel !== line.methodLabel) next.itemLocked = false;
      if (patch.detail !== undefined && patch.detail !== line.detail) next.itemLocked = false;
      if (patch.directArea !== undefined && !measure) {
        next.quantityLocked = true;
        next.specLocked = true;
      }
      return measure || patch.kind === 'lump' ? recalculate(next) : next;
    }));
  };

  const addLine = (kind: SettlementKind = 'billable') => {
    const line = newLine(jobMethods[0] || '융착식', memory);
    if (kind === 'lump') {
      line.kind = 'lump';
      line.formula = 'lump';
      line.unit = '식';
      line.quantity = '1';
      line.category = '일괄 계약';
      line.detail = '';
    }
    setLines((current) => [...current, line]);
    setMenuIndex(null);
    return lines.length;
  };

  const focusCell = (row: number, column: number) => {
    document.querySelector<HTMLElement>(`[data-cell="${row}-${column}"]`)?.focus();
  };
  const onKey = (event: KeyboardEvent, row: number, column: number) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (row + 1 >= lines.length) addLine();
    window.setTimeout(() => focusCell(Math.min(row + 1, lines.length), column), 0);
  };
  const pasteRows = (text: string, start: number) => {
    const rows = text.replace(/\r/g, '').split('\n').filter((row) => row.trim());
    if (!rows.some((row) => row.includes('\t'))) return false;
    const parsed = rows.map((row) => {
      const [methodName = '', category = '', detail = '', spec = '', quantity = '', price = '', note = ''] = row.split('\t');
      const formula = catalogItem(category.trim())?.formula ?? 'direct';
      const dims = parseLooseSpec(spec);
      const each = parseEach(spec);
      let line = newLine(methodName.trim() || jobMethods[0] || '융착식', memory);
      line = {
        ...line,
        category: category.trim() || line.category,
        detail: detail.trim(),
        formula,
        spec,
        unit: defaultUnit(category.trim() || line.category) === '대' ? '대' : formula === 'count' ? '개' : '㎡',
        quantity,
        unitPrice: price.replace(/[^0-9]/g, ''),
        note,
        touched: true,
        lengthM: dims?.lengthM || '',
        widthM: dims?.widthM || '',
        count: dims?.count || each?.count || '',
        eachArea: each?.eachArea || '',
      };
      return isCountUnit(line.unit) || formula === 'direct' ? line : recalculate(line);
    });
    setLines((current) => [...current.slice(0, start), ...parsed, ...current.slice(start + parsed.length)]);
    return true;
  };

  const remember = (line: Draft) => {
    const key = `${line.category}/${line.detail}`;
    persist({
      ...memory,
      items: {
        ...memory.items,
        [key]: { widthM: line.widthM, eachArea: line.eachArea, unit: line.unit, unitPrice: line.unitPrice.replace(/,/g, '') },
      },
    });
    setMessage('이 품목의 폭, 면적, 단위, 단가를 다음 행에 다시 씁니다.');
  };
  const addCustom = (kind: 'category' | 'detail' | 'method', value: string, category = '') => {
    const name = value.trim();
    if (!name) return;
    if (kind === 'method') {
      if (methodsOf(jobMethods, name, memory).includes(name) && memory.methods.includes(name)) return;
      if (!METHODS.includes(name) && !memory.methods.includes(name)) persist({ ...memory, methods: [...memory.methods, name] });
      return;
    }
    if (kind === 'category') {
      if (categoriesOf(memory).includes(name)) return;
      persist({ ...memory, categories: [...memory.categories, name] });
      return;
    }
    const current = memory.details[category] ?? [];
    if (detailsOf(category, memory).includes(name)) return;
    persist({ ...memory, details: { ...memory.details, [category]: [...current, name] } });
  };

  const save = async (state: 'draft' | 'confirmed') => {
    if (pending) return;
    setPending(true);
    setMessage('');
    const kept = lines.filter((line) => line.touched || line.itemLocked);
    const manual = Number(adjustment.replace(/,/g, '')) || 0;
    const payload = {
      action: 'settlement',
      jobId,
      state,
      vatMode,
      memo,
      adjustment: manual + truncation,
      expectedUpdatedAt: updatedAt,
      correctionReason: '',
      lines: kept.map(linePayload),
    };
    const send = (correctionReason: string) => fetch('/api/admin/billing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, correctionReason }),
    });
    let response = await send('');
    let data = await response.json();
    if (!response.ok && (needsReason || String(data.error ?? '').includes('사유'))) {
      const reason = window.prompt('정산 변경 사유를 입력하세요. 청구와 입금 기록은 유지됩니다.');
      if (reason && reason.trim().length >= 2) {
        response = await send(reason.trim());
        data = await response.json();
      }
    }
    setPending(false);
    setMessage(response.ok ? (state === 'confirmed' ? '정산을 저장했습니다.' : '정산을 임시 저장했습니다.') : (data.error ?? '저장하지 못했습니다.'));
    if (response.ok) {
      const fresh = await fetch(`/api/admin/billing?job=${jobId}`).then((item) => item.json()).catch(() => null);
      if (fresh?.settlement?.updatedAt) setUpdatedAt(fresh.settlement.updatedAt);
      if (state === 'confirmed') setNeedsReason(true);
      setAdjustment(String(manual + truncation));
      setTruncation(0);
      setLines(kept.map((line) => {
        const sent = linePayload(line);
        return { ...line, workItem: sent.workItem, spec: sent.spec, quantity: String(sent.quantity), itemLocked: true, specLocked: true, quantityLocked: true, touched: true };
      }));
      onChanged();
    }
  };

  const openMobile = (index: number) => {
    setMobileIndex(index);
    setMenuIndex(null);
  };

  return (
    <div className="@container/settlement fixed inset-0 z-40 overflow-x-hidden overflow-y-auto bg-[#F4F6F8] p-3 lg:left-56" onPaste={(event) => {
      const row = Number((event.target as HTMLElement).closest('[data-row]')?.getAttribute('data-row') ?? '');
      if (Number.isInteger(row) && pasteRows(event.clipboardData.getData('text'), row)) event.preventDefault();
    }}>
      <button type="button" onClick={onBack} className="text-xs font-bold text-[#15803D]">목록</button>
      <h2 className="text-lg font-black">정산 물량</h2>
      <p className="text-sm font-bold">{jobName}</p>
      <p className="text-[13px] text-[#64748B]">㎡는 치수로 계산하거나 측정 면적을 직접 넣습니다. 대, 개, 개소는 수량을 직접 입력하고 저장된 금액은 그대로 둡니다.</p>

      <div className="settlement-grid mt-2 hidden rounded-xl border border-[#E2E8F0] bg-white @min-[1100px]/settlement:block">
        <div className={`grid ${COLS} items-center gap-1 bg-[#F8FAFC] px-2 py-2 text-[13px] font-bold leading-none`}>
          <span className="whitespace-nowrap">공법</span><span className="whitespace-nowrap">품목</span><span className="whitespace-nowrap">상세품목</span><span className="whitespace-nowrap">산출규격</span><span className="whitespace-nowrap">수량(단위)</span><span className="whitespace-nowrap text-right">단가</span><span className="whitespace-nowrap text-right">공급가액</span><span />
        </div>
        {lines.map((line, index) => (
          <DesktopRow key={`${line.workItem}-${index}`} line={line} index={index} amount={line.kind === 'reference' ? 0 : lineAmount(priced[index].quantity, priced[index].unitPrice)} menuOpen={menuIndex === index} jobMethods={jobMethods} memory={memory} onUpdate={update} onKey={onKey} onMenu={() => setMenuIndex(menuIndex === index ? null : index)} onRemember={() => remember(line)} onCustom={addCustom} onMove={(delta) => { setMenuIndex(null); setLines((current) => moveLine(current, index, delta)); }} onCopy={() => { setMenuIndex(null); setLines((current) => [...current.slice(0, index + 1), { ...line }, ...current.slice(index + 1)]); }} onDelete={() => { if (!window.confirm('이 품목을 삭제할까요? 저장하면 정산에서 빠지고, 청구와 입금 기록은 남습니다.')) return; setMenuIndex(null); setLines((current) => current.filter((_, lineIndex) => lineIndex !== index)); }} />
        ))}
      </div>

      <div className="mt-3 space-y-2 @min-[1100px]/settlement:hidden">
        {lines.map((line, index) => {
          const amount = line.kind === 'reference' ? 0 : lineAmount(priced[index].quantity, priced[index].unitPrice);
          return (
            <button key={`${line.workItem}-${index}`} type="button" onClick={() => openMobile(index)} className="block w-full rounded-2xl border border-[#E2E8F0] bg-white p-3 text-left">
              <span className="flex items-center justify-between gap-3 text-sm font-black">
                <span className="min-w-0 truncate">{line.kind === 'reference' ? '참고 ' : line.kind === 'lump' ? '일괄 ' : ''}{[line.methodLabel, line.category, line.detail].filter(Boolean).join(' · ') || line.workItem || '품목'}</span>
                <span className="shrink-0">{formatWon(amount)}</span>
              </span>
              <span className="mt-1 block truncate text-xs text-[#475569]">{displaySpec(line) || '규격 없음'} · {line.quantity || '0'}{line.unit} · {moneyText(line.unitPrice) || '0'}원</span>
            </button>
          );
        })}
      </div>

      <div className="settlement-tools mt-2 flex flex-wrap items-center gap-1">
        <button type="button" className="h-9 rounded-full border bg-white px-3 text-[13px] font-bold lg:h-8" onClick={() => { const index = addLine(); if (sheetIsNarrow()) setMobileIndex(index); }}>품목 추가</button>
        <button type="button" className="h-9 rounded-full border bg-white px-3 text-[13px] font-bold lg:h-8" onClick={() => { const index = addLine('lump'); if (sheetIsNarrow()) setMobileIndex(index); }}>일괄 계약</button>
        <label className="text-[13px] font-bold">절사
          <select aria-label="절사 단위" value={truncationUnit} onChange={(event) => setTruncationUnit(event.target.value)} className="ml-1 h-9 rounded border bg-white px-2 lg:h-8 lg:pr-5 lg:text-[13px]!">
            <option value="10">10원</option>
            <option value="100">100원</option>
            <option value="1000">1,000원</option>
            <option value="10000">10,000원</option>
          </select>
        </label>
        <button type="button" className="h-9 rounded-full border bg-white px-3 text-[13px] font-bold lg:h-8" onClick={() => setTruncation(truncationAdjustment(money.base, manualAdjustment, Number(truncationUnit), vatMode))}>공급가액 절사</button>
        <label className="text-[13px] font-bold">부가세
          <select aria-label="부가세" value={vatMode} onChange={(event) => setVatMode(event.target.value as VatMode)} className="ml-1 h-9 rounded border bg-white px-2 lg:h-8 lg:pr-5 lg:text-[13px]!">
            <option value="exclusive">별도</option>
            <option value="inclusive">포함</option>
            <option value="none">없음</option>
          </select>
        </label>
        <label className="text-[13px] font-bold">조정금액
          <input aria-label="조정금액" inputMode="numeric" value={adjustment} onChange={(event) => setAdjustment(event.target.value.replace(/[^0-9-]/g, ''))} className="ml-1 h-9 w-28 rounded border px-2 text-right lg:h-8 lg:w-24 lg:text-[13px]!" />
        </label>
        {truncation !== 0 && <span className="text-[13px] font-bold">절사 {formatWon(truncation)}</span>}
      </div>
      {ready && <details key={jobId} className="mt-2" ref={(node) => { if (node && memo.trim() && node.dataset.opened !== '1') { node.open = true; node.dataset.opened = '1'; } }}>
        <summary className="cursor-pointer text-[13px] font-bold">정산 메모</summary>
        <textarea aria-label="정산 메모" value={memo} onChange={(event) => setMemo(event.target.value)} placeholder="정산 메모" className="mt-1 min-h-14 w-full rounded-xl border border-[#E2E8F0] p-2 text-[13px]" />
      </details>}
      <div className="mt-2 grid grid-cols-2 gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 text-[13px] lg:grid-cols-4">
        <p>공급가액 <b>{formatWon(money.supply)}</b></p>
        <p>부가세 <b>{formatWon(money.vat)}</b></p>
        <p>조정금액 <b>{formatWon(money.adjustment)}</b></p>
        <p>최종 정산금액 <b>{formatWon(money.total)}</b></p>
      </div>
      {message && <p className="mt-2 text-sm font-bold">{message}</p>}
      {!ready && <p className="mt-2 text-sm">불러오는 중...</p>}
      <div className="mt-3 grid grid-cols-2 gap-2 pb-4 lg:flex lg:justify-end">
        <button type="button" disabled={pending} onClick={() => void save('draft')} className="h-12 rounded-full border bg-white text-sm font-bold disabled:opacity-60 lg:h-10 lg:w-36 lg:text-[13px]">{pending ? '저장 중' : '임시 저장'}</button>
        <button type="button" disabled={pending} onClick={() => void save('confirmed')} className="h-12 rounded-full bg-[#15803D] text-sm font-black text-white disabled:opacity-60 lg:h-10 lg:w-40 lg:text-[13px]">{pending ? '저장 중' : '정산 저장'}</button>
      </div>

      {mobileIndex !== null && lines[mobileIndex] && (
        <MobileEditor line={lines[mobileIndex]} memory={memory} jobMethods={jobMethods} onChange={(patch, measure) => update(mobileIndex, patch, measure)} onCustom={addCustom} onClose={() => setMobileIndex(null)} onApply={() => setMobileIndex(null)} onNext={() => { const index = addLine(); setMobileIndex(index); }} onDelete={() => { if (!window.confirm('이 품목을 삭제할까요? 저장하면 정산에서 빠지고, 청구와 입금 기록은 남습니다.')) return; setLines((current) => current.filter((_, lineIndex) => lineIndex !== mobileIndex)); setMobileIndex(null); }} />
      )}
    </div>
  );
}

function sheetIsNarrow() {
  const viewport = window.innerWidth;
  const sheet = (viewport >= 1024 ? viewport - 224 : viewport) - 24;
  return sheet < 1100;
}

function moveLine(lines: Draft[], index: number, delta: number) {
  const next = index + delta;
  if (next < 0 || next >= lines.length) return lines;
  const copy = [...lines];
  const [item] = copy.splice(index, 1);
  copy.splice(next, 0, item);
  return copy;
}

function Choice({ label, value, options, custom, compact, cell, onChange, onCustom, onKey }: { label: string; value: string; options: string[]; custom: boolean; compact?: boolean; cell?: string; onChange: (value: string, custom: boolean) => void; onCustom: (value: string) => void; onKey?: (event: KeyboardEvent<HTMLElement>) => void }) {
  const listed = value !== '' && options.includes(value);
  const showCustom = custom || (value !== '' && !listed);
  const selectClass = compact ? `${compactClass} w-full min-w-0 pr-5!` : fieldClass;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <select data-cell={cell} aria-label={label} value={showCustom ? '__custom' : value} onKeyDown={onKey} onChange={(event) => onChange(event.target.value === '__custom' ? (listed ? '' : value) : event.target.value, event.target.value === '__custom')} className={selectClass}>
        <option value="">선택</option>
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
        <option value="__custom">직접 입력</option>
      </select>
      {showCustom && <input aria-label={`${label} 직접 입력`} value={value} placeholder={`${label} 입력`} onChange={(event) => onChange(event.target.value, true)} onBlur={() => onCustom(value)} className={selectClass} />}
    </span>
  );
}

function MeasureFields({ line, compact, onChange }: { line: Draft; compact?: boolean; onChange: (patch: Partial<Draft>, measure?: boolean) => void }) {
  const input = compact ? `${compactClass} w-14 shrink-0 px-1 text-right tabular-nums` : fieldClass;
  const countInput = compact ? `${compactClass} w-12 shrink-0 px-1 text-right tabular-nums` : fieldClass;
  const unitClass = 'shrink-0 text-[12px] leading-none text-[#64748B]';
  const choices = widthChoices(line.formula);
  const customWidth = choices.length > 0 && line.widthM !== '' && !choices.includes(line.widthM);
  if (line.kind === 'lump' || line.formula === 'lump') return <span className="text-xs text-[#64748B]">1식</span>;
  if (isCountUnit(line.unit) || line.formula === 'direct') {
    return <input aria-label="산출규격" value={line.spec} placeholder="규격(선택)" onChange={(event) => onChange({ spec: event.target.value, specLocked: true }, false)} className={compact ? `${compactClass} w-full` : fieldClass} />;
  }
  const areaMode = line.directArea || line.formula === 'areaOnly';
  return (
    <span className="flex min-w-0 items-center gap-1">
      <select aria-label="산출 방식" value={areaMode ? 'area' : 'size'} onChange={(event) => onChange({ directArea: event.target.value === 'area', formula: event.target.value === 'area' ? line.formula : (catalogItem(line.category)?.formula ?? line.formula) }, false)} className={compact ? `${compactClass} w-[4.75rem] shrink-0` : fieldClass}>
        <option value="size">치수</option>
        <option value="area">면적</option>
      </select>
      {areaMode ? (
        <span className="flex items-center gap-1">
          <input aria-label="면적" inputMode="decimal" value={line.areaText} placeholder="면적" onChange={(event) => onChange({ areaText: digits(event.target.value), directArea: true }, true)} className={input} />
          <span className={unitClass}>㎡</span>
        </span>
      ) : line.formula === 'count' ? (
        <span className="flex items-center gap-1">
          <input aria-label="개수" inputMode="decimal" value={line.count} placeholder="개수" onChange={(event) => onChange({ count: digits(event.target.value) }, true)} className={countInput} />
          <span className={unitClass}>개</span>
        </span>
      ) : line.formula === 'symbol' ? (
        <>
          <input aria-label="개당 면적" inputMode="decimal" value={line.eachArea} placeholder="개당" onChange={(event) => onChange({ eachArea: digits(event.target.value) }, true)} className={input} />
          <span className={unitClass}>㎡</span>
          <span className="shrink-0 text-[12px] leading-none">×</span>
          <input aria-label="개수" inputMode="decimal" value={line.count} placeholder="개수" onChange={(event) => onChange({ count: digits(event.target.value) }, true)} className={countInput} />
          <span className={unitClass}>개</span>
        </>
      ) : (
        <>
          <input data-spec="length" aria-label="길이" inputMode="decimal" value={line.lengthM} placeholder="길이" onChange={(event) => onChange({ lengthM: digits(event.target.value) }, true)} className={input} />
          <span className={unitClass}>m</span>
          <span className="shrink-0 text-[12px] leading-none">×</span>
          {choices.length > 0 && !customWidth ? (
            <select aria-label="폭" value={choices.includes(line.widthM) ? line.widthM : 'custom'} onChange={(event) => onChange({ widthM: event.target.value === 'custom' ? '' : event.target.value }, true)} className={compact ? `${compactClass} w-[4.5rem] shrink-0 text-right` : `${fieldClass} text-right`}>
              {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
              <option value="custom">직접</option>
            </select>
          ) : (
            <input aria-label="폭" inputMode="decimal" value={line.widthM} placeholder="폭" onChange={(event) => onChange({ widthM: digits(event.target.value) }, true)} className={input} />
          )}
          <span className={unitClass}>m</span>
          <span className="shrink-0 text-[12px] leading-none">×</span>
          <input aria-label="개수" inputMode="decimal" value={line.count} placeholder="개수" onChange={(event) => onChange({ count: digits(event.target.value) }, true)} className={countInput} />
          <span className={unitClass}>개</span>
        </>
      )}
    </span>
  );
}

function DesktopRow({ line, index, amount, menuOpen, jobMethods, memory, onUpdate, onKey, onMenu, onRemember, onCustom, onMove, onCopy, onDelete }: {
  line: Draft;
  index: number;
  amount: number;
  menuOpen: boolean;
  jobMethods: string[];
  memory: MemoryFile;
  onUpdate: (index: number, patch: Partial<Draft>, measure?: boolean) => void;
  onKey: (event: KeyboardEvent, row: number, column: number) => void;
  onMenu: () => void;
  onRemember: () => void;
  onCustom: (kind: 'category' | 'detail' | 'method', value: string, category?: string) => void;
  onMove: (delta: number) => void;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const [box, setBox] = useState<{ top: number; left: number } | null>(null);
  const units = line.kind === 'lump' ? ['식'] : (UNITS.includes(line.unit) ? UNITS : [...UNITS, line.unit]);
  const quantityDirect = isCountUnit(line.unit) || line.formula === 'direct' || line.kind === 'lump';
  const menu = menuOpen && box ? (
    <div className="fixed z-[80] w-40 rounded-xl border border-[#E2E8F0] bg-white p-1 text-[13px] shadow-lg" style={{ top: box.top, left: box.left }}>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => { onUpdate(index, { noteOpen: !line.noteOpen }); onMenu(); }}>비고</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => { onUpdate(index, { kind: 'billable', formula: catalogItem(line.category)?.formula ?? line.formula }, line.kind === 'lump'); onMenu(); }}>합산</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => { onUpdate(index, { kind: 'lump', formula: 'lump', unit: '식', quantity: '1' }, true); onMenu(); }}>일괄 계약</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => { onUpdate(index, { kind: 'reference' }); onMenu(); }}>참고 물량</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => { onRemember(); onMenu(); }}>값 기억</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => onMove(-1)}>위로</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={() => onMove(1)}>아래로</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold hover:bg-[#F8FAFC]" onClick={onCopy}>복제</button>
      <button type="button" className="block h-8 w-full rounded px-2 text-left font-bold text-[#B91C1C] hover:bg-[#FEF2F2]" onClick={onDelete}>삭제</button>
    </div>
  ) : null;
  return (
    <div data-row={index} className={`border-t border-[#E2E8F0] ${index % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}`}>
      <div className={`grid ${COLS} min-h-[34px] items-center gap-1 px-2 py-[2px]`}>
        <Choice compact label="공법" value={line.methodLabel} options={methodsOf(jobMethods, line.methodLabel, memory)} custom={line.customMethod} onChange={(value, custom) => onUpdate(index, { methodLabel: value, customMethod: custom })} onCustom={(value) => onCustom('method', value)} onKey={(event) => onKey(event, index, 0)} cell={`${index}-0`} />
        <Choice compact label="품목" value={line.category} options={categoriesOf(memory)} custom={line.customCategory} onChange={(value, custom) => onUpdate(index, { category: value, customCategory: custom, customDetail: false, detail: custom ? '' : (detailsOf(value, memory)[0] ?? '') })} onCustom={(value) => onCustom('category', value)} onKey={(event) => onKey(event, index, 1)} cell={`${index}-1`} />
        <Choice compact label="상세품목" value={line.detail} options={detailsOf(line.category, memory)} custom={line.customDetail} onChange={(value, custom) => onUpdate(index, { detail: value, customDetail: custom })} onCustom={(value) => onCustom('detail', value, line.category)} onKey={(event) => onKey(event, index, 2)} cell={`${index}-2`} />
        <div data-cell={`${index}-3`} onKeyDown={(event) => onKey(event, index, 3)} className="min-w-0">
          <MeasureFields compact line={line} onChange={(patch, measure) => onUpdate(index, patch, measure)} />
        </div>
        <div className="flex min-w-0 gap-1">
          <input data-cell={`${index}-4`} aria-label="수량" inputMode="decimal" readOnly={!quantityDirect} value={line.quantity} onChange={(event) => onUpdate(index, { quantity: digits(event.target.value), quantityLocked: true })} onKeyDown={(event) => onKey(event, index, 4)} className={`${compactClass} w-14 shrink-0 px-1 text-right tabular-nums ${quantityDirect ? '' : 'bg-[#F8FAFC]'}`} />
          <select aria-label="단위" value={line.unit} onChange={(event) => onUpdate(index, { unit: event.target.value })} className={`${compactClass} w-14 shrink-0`}>
            {(line.kind === 'lump' ? ['식'] : units).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
          </select>
        </div>
        <input data-cell={`${index}-5`} aria-label="단가" inputMode="numeric" value={moneyText(line.unitPrice)} onChange={(event) => onUpdate(index, { unitPrice: event.target.value.replace(/[^0-9]/g, '') })} onKeyDown={(event) => onKey(event, index, 5)} className={`${compactClass} w-full px-1 text-right tabular-nums`} />
        <span className="whitespace-nowrap text-right text-[13px] font-bold tabular-nums">{line.kind === 'reference' ? '참고' : formatWon(amount)}</span>
        <button data-menu={index} type="button" aria-label={line.note ? '상세 옵션, 비고 있음' : '상세 옵션'} aria-expanded={menuOpen} onClick={(event) => { event.stopPropagation(); const rect = event.currentTarget.getBoundingClientRect(); setBox({ top: Math.min(window.innerHeight - 280, rect.bottom + 4), left: Math.max(8, rect.right - 160) }); onMenu(); }} className="h-[30px] w-7 rounded border text-[13px] font-black">⋯</button>
      </div>
      {menu && createPortal(menu, document.body)}
      {line.noteOpen && <div className="px-2 pb-1"><input aria-label="비고" value={line.note} placeholder="비고" onChange={(event) => onUpdate(index, { note: event.target.value })} className={`${compactClass} w-full`} /></div>}
    </div>
  );
}

function MobileEditor({ line, memory, jobMethods, onChange, onCustom, onClose, onApply, onNext, onDelete }: {
  line: Draft;
  memory: MemoryFile;
  jobMethods: string[];
  onChange: (patch: Partial<Draft>, measure?: boolean) => void;
  onCustom: (kind: 'category' | 'detail' | 'method', value: string, category?: string) => void;
  onClose: () => void;
  onApply: () => void;
  onNext: () => void;
  onDelete: () => void;
}) {
  const units = UNITS.includes(line.unit) ? UNITS : [...UNITS, line.unit];
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-[#F4F6F8] p-3 @min-[1100px]/settlement:hidden">
      <button type="button" onClick={onClose} className="text-xs font-bold text-[#15803D]">목록으로</button>
      <h3 className="mt-2 text-lg font-black">품목 {line.category || '추가'}</h3>
      <div className="mt-3 space-y-3 rounded-2xl border border-[#E2E8F0] bg-white p-3">
        <label className="block text-xs font-bold">공법
          <span className="mt-1 block"><Choice label="공법" value={line.methodLabel} options={methodsOf(jobMethods, line.methodLabel, memory)} custom={line.customMethod} onChange={(value, custom) => onChange({ methodLabel: value, customMethod: custom })} onCustom={(value) => onCustom('method', value)} /></span>
        </label>
        <label className="block text-xs font-bold">품목
          <span className="mt-1 block"><Choice label="품목" value={line.category} options={categoriesOf(memory)} custom={line.customCategory} onChange={(value, custom) => onChange({ category: value, customCategory: custom, customDetail: false, detail: custom ? '' : (detailsOf(value, memory)[0] ?? '') })} onCustom={(value) => onCustom('category', value)} /></span>
        </label>
        <label className="block text-xs font-bold">상세품목
          <span className="mt-1 block"><Choice label="상세품목" value={line.detail} options={detailsOf(line.category, memory)} custom={line.customDetail} onChange={(value, custom) => onChange({ detail: value, customDetail: custom })} onCustom={(value) => onCustom('detail', value, line.category)} /></span>
        </label>
        <label className="block text-xs font-bold">산출규격
          <span className="mt-1 block"><MeasureFields line={line} onChange={onChange} /></span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-bold">수량
            <input aria-label="수량" inputMode="decimal" readOnly={!(isCountUnit(line.unit) || line.formula === 'direct' || line.kind === 'lump')} value={line.quantity} onChange={(event) => onChange({ quantity: digits(event.target.value), quantityLocked: true })} className={`${fieldClass} mt-1 text-right`} />
          </label>
          <label className="text-xs font-bold">단위
            <select aria-label="단위" value={line.unit} onChange={(event) => onChange({ unit: event.target.value })} className={`${fieldClass} mt-1`}>
              {(line.kind === 'lump' ? ['식'] : units).map((unit) => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-xs font-bold">단가
          <input aria-label="단가" inputMode="numeric" value={moneyText(line.unitPrice)} onChange={(event) => onChange({ unitPrice: event.target.value.replace(/[^0-9]/g, '') })} className={`${fieldClass} mt-1 text-right`} />
        </label>
        <label className="block text-xs font-bold">합산
          <select aria-label="합산 구분" value={line.kind} onChange={(event) => onChange(event.target.value === 'lump' ? { kind: 'lump', formula: 'lump', unit: '식', quantity: '1' } : { kind: event.target.value as SettlementKind, formula: event.target.value === 'billable' ? (catalogItem(line.category)?.formula ?? line.formula) : line.formula }, event.target.value === 'lump')} className={`${fieldClass} mt-1`}>
            <option value="billable">합산</option>
            <option value="lump">일괄 계약</option>
            <option value="reference">참고 물량</option>
          </select>
        </label>
        <details>
          <summary className="text-xs font-bold">비고</summary>
          <input aria-label="비고" value={line.note} onChange={(event) => onChange({ note: event.target.value })} className={`${fieldClass} mt-1`} />
        </details>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 pb-4">
        <button type="button" onClick={onApply} className="h-12 rounded-full border bg-white text-sm font-bold">품목 적용</button>
        <button type="button" onClick={onNext} className="h-12 rounded-full bg-[#15803D] text-sm font-black text-white">적용 후 다음</button>
        <button type="button" onClick={onDelete} className="col-span-2 h-11 rounded-full border border-[#FECACA] text-sm font-bold text-[#B91C1C]">품목 삭제</button>
      </div>
    </div>
  );
}
