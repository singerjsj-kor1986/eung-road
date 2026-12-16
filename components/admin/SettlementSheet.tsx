'use client';

import { Fragment, KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { formatWon, lineAmount, settlementMoney, SettlementKind, VatMode } from '@/lib/admin/billingMath';
import { measuredQuantity, measuredSpec, measureFromSpec, MeasureInput, MeasureMode } from '@/lib/admin/settlementMeasure';

interface Draft {
  quickId: string;
  kind: SettlementKind;
  workItem: string;
  spec: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  note: string;
  measure: MeasureInput | null;
  symbolDirect: boolean;
}

interface ItemMemory {
  widthMm: string;
  widthM: string;
  heightM: string;
  eachArea: string;
  unit: string;
  unitPrice: string;
}

const UNITS = ['㎡', 'm', 'EA', '식', 'kg', 'L'];
const MEMORY_KEY = 'eung-settlement-entry';
const QUICK: Array<{ id: string; label: string; mode: MeasureMode; name: string }> = [
  { id: 'white', label: '백색차선', mode: 'lane', name: '백색차선' },
  { id: 'yellow', label: '황색차선', mode: 'lane', name: '황색차선' },
  { id: 'cross', label: '횡단보도', mode: 'area', name: '횡단보도' },
  { id: 'stop', label: '정지선', mode: 'area', name: '정지선' },
  { id: 'bump', label: '방지턱', mode: 'area', name: '방지턱' },
  { id: 'guide', label: '유도선', mode: 'area', name: '유도선' },
  { id: 'symbol', label: '문자·기호', mode: 'symbol', name: '문자·기호' },
  { id: 'custom', label: '직접 입력', mode: 'direct', name: '' },
  { id: 'lump', label: '일괄 계약', mode: 'lump', name: '일괄 계약금액' },
];

const emptyMeasure = (mode: MeasureMode, memory?: ItemMemory, widthMm = '', eachArea = ''): MeasureInput => ({
  mode,
  lengthM: '',
  widthMm: memory?.widthMm || widthMm,
  widthM: memory?.widthM || '',
  heightM: memory?.heightM || '',
  count: '1',
  eachArea: memory?.eachArea || eachArea,
  directArea: '',
});

const emptyLine = (): Draft => ({
  quickId: '',
  kind: 'billable',
  workItem: '',
  spec: '',
  unit: '㎡',
  quantity: '',
  unitPrice: '',
  note: '',
  measure: null,
  symbolDirect: false,
});

function quickIdFor(workItem: string) {
  return QUICK.find((item) => item.name && workItem.endsWith(item.name))?.id ?? '';
}

function moneyText(value: string) {
  const digits = value.replace(/,/g, '');
  if (!digits || digits === '-') return digits;
  const amount = Number(digits);
  return Number.isFinite(amount) ? new Intl.NumberFormat('ko-KR').format(amount) : value;
}

function readMemory(): { widthMm: string; unitPrice: string; items: Record<string, ItemMemory> } {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(MEMORY_KEY) ?? '{}') as { widthMm?: string; unitPrice?: string; items?: Record<string, ItemMemory> };
    return { widthMm: parsed.widthMm ?? '', unitPrice: parsed.unitPrice ?? '', items: parsed.items ?? {} };
  } catch {
    return { widthMm: '', unitPrice: '', items: {} };
  }
}

function withMeasure(line: Draft, measure: MeasureInput, symbolDirect = line.symbolDirect): Draft {
  const quantity = measuredQuantity(measure, symbolDirect);
  return {
    ...line,
    measure,
    symbolDirect,
    quantity: quantity === null ? line.quantity : String(quantity),
    spec: measuredSpec(measure, symbolDirect),
  };
}

export default function SettlementSheet({ jobId, onBack, onChanged }: { jobId: string; onBack: () => void; onChanged: () => void }) {
  const [lines, setLines] = useState<Draft[]>([emptyLine()]);
  const [vatMode, setVatMode] = useState<VatMode>('exclusive');
  const [memo, setMemo] = useState('');
  const [adjustment, setAdjustment] = useState('0');
  const [jobName, setJobName] = useState('');
  const [method, setMethod] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [memory, setMemory] = useState<Record<string, ItemMemory>>({});
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [needsReason, setNeedsReason] = useState(false);
  const [updatedAt, setUpdatedAt] = useState('');

  useEffect(() => {
    const stored = readMemory();
    setWidthMm(stored.widthMm);
    setUnitPrice(stored.unitPrice);
    setMemory(stored.items);
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/billing?job=${jobId}`).then((response) => response.json()).then((data) => {
      if (!active) return;
      setJobName(data.job?.siteName ?? '');
      setMethod((data.job?.workMethods ?? []).join(', '));
      setVatMode(data.settlement?.vatMode ?? 'exclusive');
      setMemo(data.settlement?.memo ?? '');
      setAdjustment(String(data.settlement?.adjustment ?? 0));
      setUpdatedAt(data.settlement?.updatedAt ?? '');
      setNeedsReason(data.settlement?.state === 'confirmed' || Boolean(data.invoice) || (data.payments ?? []).some((item: { cancelledAt?: string | null }) => !item.cancelledAt));
      if (data.settlement?.lines?.length) {
        setLines(data.settlement.lines.map((line: { kind?: SettlementKind; workItem: string; spec: string; unit: string; quantity: number; unitPrice: number; note?: string }) => {
          const restored = measureFromSpec(line.spec ?? '');
          return {
            ...emptyLine(),
            quickId: quickIdFor(line.workItem),
            kind: line.kind === 'reference' || line.kind === 'lump' ? line.kind : 'billable',
            workItem: line.workItem,
            spec: line.spec,
            unit: line.unit,
            quantity: String(line.quantity),
            unitPrice: String(line.unitPrice),
            note: line.note ?? '',
            measure: restored?.measure ?? null,
            symbolDirect: restored?.symbolDirect ?? false,
          };
        }));
      }
    }).catch(() => {
      if (active) setMessage('정산을 불러오지 못했습니다.');
    });
    return () => {
      active = false;
    };
  }, [jobId]);

  const persist = (nextWidth: string, nextPrice: string, items: Record<string, ItemMemory>) => {
    try {
      window.localStorage.setItem(MEMORY_KEY, JSON.stringify({ widthMm: nextWidth, unitPrice: nextPrice, items }));
    } catch {
      // 이 브라우저에 값을 남기지 못해도 현재 화면의 새 행에는 적용합니다.
    }
  };

  const priced = useMemo(() => lines.map((line) => ({
    kind: line.kind,
    quantity: Number(line.quantity.replace(/,/g, '')) || 0,
    unitPrice: Number(line.unitPrice.replace(/,/g, '')) || 0,
  })), [lines]);
  const money = settlementMoney(priced, vatMode, Number(adjustment.replace(/,/g, '')) || 0);

  const update = (index: number, patch: Partial<Draft>) => {
    setLines((current) => current.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  };
  const updateMeasure = (index: number, patch: Partial<MeasureInput>, symbolDirect?: boolean) => {
    setLines((current) => current.map((line, lineIndex) => {
      if (lineIndex !== index || !line.measure) return line;
      return withMeasure(line, { ...line.measure, ...patch }, symbolDirect ?? line.symbolDirect);
    }));
  };
  const move = (index: number, delta: number) => {
    setLines((current) => {
      const next = index + delta;
      if (next < 0 || next >= current.length) return current;
      const copy = [...current];
      const [item] = copy.splice(index, 1);
      copy.splice(next, 0, item);
      return copy;
    });
  };
  const focusCell = (row: number, column: number) => {
    const target = document.querySelector<HTMLElement>(`[data-cell="${row}-${column}"]`);
    target?.focus();
  };
  const onKey = (event: KeyboardEvent, row: number, column: number) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (row + 1 >= lines.length) setLines((current) => [...current, { ...emptyLine(), unitPrice }]);
    window.setTimeout(() => focusCell(row + 1, column), 0);
  };
  const pasteRows = (text: string, start: number) => {
    const rows = text.replace(/\r/g, '').split('\n').filter((row) => row.trim());
    if (!rows.some((row) => row.includes('\t'))) return false;
    const parsed = rows.map((row) => {
      const [workItem = '', spec = '', quantity = '', unit = '', price = '', note = ''] = row.split('\t');
      return { ...emptyLine(), workItem, spec, quantity, unit: unit || '㎡', unitPrice: price.replace(/,/g, ''), note };
    });
    setLines((current) => [...current.slice(0, start), ...parsed, ...current.slice(start + parsed.length)]);
    return true;
  };
  const addQuick = (item: (typeof QUICK)[number]) => {
    const saved = memory[item.id];
    const price = saved?.unitPrice || unitPrice;
    const workItem = [method.trim(), item.name].filter(Boolean).join(' ');
    let line: Draft = {
      ...emptyLine(),
      quickId: item.id,
      workItem,
      unit: item.mode === 'lump' ? '식' : (saved?.unit || '㎡'),
      unitPrice: price,
      kind: item.mode === 'lump' ? 'lump' : 'billable',
      quantity: item.mode === 'lump' ? '1' : '',
    };
    if (item.mode === 'lane' || item.mode === 'area' || item.mode === 'symbol') {
      line = withMeasure(line, emptyMeasure(item.mode, saved, widthMm));
    }
    setLines((current) => [...current, line]);
  };
  const remember = (line: Draft) => {
    if (!line.quickId || !line.measure) return;
    const items = {
      ...memory,
      [line.quickId]: {
        widthMm: line.measure.widthMm,
        widthM: line.measure.widthM,
        heightM: line.measure.heightM,
        eachArea: line.measure.eachArea,
        unit: line.unit,
        unitPrice: line.unitPrice.replace(/,/g, ''),
      },
    };
    setMemory(items);
    persist(widthMm, unitPrice, items);
    setMessage('이 품목의 폭, 면적, 단위, 단가를 다음 행에 다시 씁니다.');
  };

  const save = async (state: 'draft' | 'confirmed') => {
    if (pending) return;
    setPending(true);
    setMessage('');
    const payload = {
      action: 'settlement',
      jobId,
      state,
      vatMode,
      memo,
      adjustment: Number(adjustment.replace(/,/g, '')) || 0,
      expectedUpdatedAt: updatedAt,
      correctionReason: '',
      lines: lines.filter((line) => line.workItem.trim() || Number(line.quantity.replace(/,/g, '')) || Number(line.unitPrice.replace(/,/g, ''))).map((line) => ({
        kind: line.kind,
        workItem: line.workItem,
        spec: line.spec,
        unit: line.unit,
        note: line.note,
        quantity: Number(line.quantity.replace(/,/g, '')) || 0,
        unitPrice: Number(line.unitPrice.replace(/,/g, '')) || 0,
      })),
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
    if (response.ok) onChanged();
  };

  const fields = (line: Draft, index: number) => [
    <input key="item" data-cell={`${index}-0`} aria-label="품목" value={line.workItem} onChange={(event) => update(index, { workItem: event.target.value })} onKeyDown={(event) => onKey(event, index, 0)} onPaste={(event) => { if (pasteRows(event.clipboardData.getData('text'), index)) event.preventDefault(); }} className="min-h-11 w-full rounded border border-[#E2E8F0] px-2 text-sm" />,
    <input key="spec" data-cell={`${index}-1`} aria-label="규격" value={line.spec} onChange={(event) => update(index, { spec: event.target.value })} onKeyDown={(event) => onKey(event, index, 1)} className="min-h-11 w-full rounded border border-[#E2E8F0] px-2 text-sm" />,
    <input key="qty" data-cell={`${index}-2`} aria-label="수량" inputMode="decimal" value={line.quantity} onChange={(event) => update(index, { quantity: event.target.value.replace(/[^0-9.]/g, '') })} onKeyDown={(event) => onKey(event, index, 2)} className="min-h-11 w-full rounded border border-[#E2E8F0] px-2 text-right text-sm" />,
    <input key="unit" data-cell={`${index}-3`} aria-label="단위" list="settlement-units" value={line.unit} onChange={(event) => update(index, { unit: event.target.value })} onKeyDown={(event) => onKey(event, index, 3)} className="min-h-11 w-full rounded border border-[#E2E8F0] px-2 text-sm" />,
    <input key="price" data-cell={`${index}-4`} aria-label="단가" inputMode="numeric" value={moneyText(line.unitPrice)} onChange={(event) => update(index, { unitPrice: event.target.value.replace(/[^0-9]/g, '') })} onKeyDown={(event) => onKey(event, index, 4)} className="min-h-11 w-full rounded border border-[#E2E8F0] px-2 text-right text-sm" />,
    <input key="note" data-cell={`${index}-5`} aria-label="비고" value={line.note} onChange={(event) => update(index, { note: event.target.value })} onKeyDown={(event) => onKey(event, index, 5)} className="min-h-11 w-full rounded border border-[#E2E8F0] px-2 text-sm" />,
  ];

  const measureFields = (line: Draft, index: number) => {
    if (!line.measure) return null;
    const inputClass = 'h-11 w-24 rounded border border-[#E2E8F0] px-2 text-right text-sm';
    return (
      <div className="flex flex-wrap items-end gap-2 text-xs">
        {line.measure.mode === 'lane' && (
          <>
            <label>길이(m)<input aria-label="길이" inputMode="decimal" value={line.measure.lengthM} onChange={(event) => updateMeasure(index, { lengthM: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
            <label>폭(mm)<input aria-label="폭" inputMode="decimal" value={line.measure.widthMm} onChange={(event) => updateMeasure(index, { widthMm: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
            <label>개수<input aria-label="개수" inputMode="decimal" value={line.measure.count} onChange={(event) => updateMeasure(index, { count: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
          </>
        )}
        {line.measure.mode === 'area' && (
          <>
            <label>가로(m)<input aria-label="가로" inputMode="decimal" value={line.measure.widthM} onChange={(event) => updateMeasure(index, { widthM: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
            <label>세로(m)<input aria-label="세로" inputMode="decimal" value={line.measure.heightM} onChange={(event) => updateMeasure(index, { heightM: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
            <label>개수<input aria-label="개수" inputMode="decimal" value={line.measure.count} onChange={(event) => updateMeasure(index, { count: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
          </>
        )}
        {line.measure.mode === 'symbol' && (
          <>
            <button type="button" className="h-11 rounded-full border px-3 font-bold" onClick={() => updateMeasure(index, {}, !line.symbolDirect)}>{line.symbolDirect ? '면적 직접 입력' : '개당 면적'}</button>
            {line.symbolDirect ? (
              <label>면적(㎡)<input aria-label="직접 면적" inputMode="decimal" value={line.measure.directArea} onChange={(event) => updateMeasure(index, { directArea: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
            ) : (
              <>
                <label>개당(㎡)<input aria-label="개당 면적" inputMode="decimal" value={line.measure.eachArea} onChange={(event) => updateMeasure(index, { eachArea: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
                <label>개수<input aria-label="개수" inputMode="decimal" value={line.measure.count} onChange={(event) => updateMeasure(index, { count: event.target.value.replace(/[^0-9.]/g, '') })} className={inputClass} /></label>
              </>
            )}
          </>
        )}
        <button type="button" className="h-11 rounded-full border px-3 font-bold" onClick={() => remember(line)}>이 품목 값 기억</button>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-[#F4F6F8] p-3 pb-28 lg:left-56">
      <datalist id="settlement-units">{UNITS.map((unit) => <option key={unit} value={unit} />)}</datalist>
      <button type="button" onClick={onBack} className="text-xs font-bold text-[#15803D]">목록</button>
      <h2 className="text-lg font-black">정산 물량</h2>
      <p className="text-sm font-bold">{jobName}</p>
      <p className="text-[11px] text-[#64748B]">참고 물량은 합산하지 않습니다. 일괄 계약금액은 1식 행만 합산하고, 상세 물량은 참고로 남깁니다. 이미 저장된 물량은 치수를 바꾸기 전까지 그대로 둡니다.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-[#E2E8F0] bg-white p-3 text-xs">
        <label className="font-bold">기본 공법
          <input aria-label="기본 공법" value={method} onChange={(event) => setMethod(event.target.value)} className="mt-1 block h-11 w-48 rounded border border-[#E2E8F0] px-2 text-sm font-normal" />
        </label>
        <label className="font-bold">기본 폭(mm)
          <input aria-label="기본 폭" inputMode="decimal" value={widthMm} onChange={(event) => { const next = event.target.value.replace(/[^0-9.]/g, ''); setWidthMm(next); persist(next, unitPrice, memory); }} className="mt-1 block h-11 w-28 rounded border border-[#E2E8F0] px-2 text-right text-sm font-normal" />
        </label>
        <label className="font-bold">기본 단가
          <input aria-label="기본 단가" inputMode="numeric" value={moneyText(unitPrice)} onChange={(event) => { const next = event.target.value.replace(/[^0-9]/g, ''); setUnitPrice(next); persist(widthMm, next, memory); }} className="mt-1 block h-11 w-32 rounded border border-[#E2E8F0] px-2 text-right text-sm font-normal" />
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {QUICK.map((item) => (
          <button key={item.id} type="button" className="h-11 rounded-full border bg-white px-3 text-xs font-bold" onClick={() => addQuick(item)}>{item.label}</button>
        ))}
      </div>
      <div className="mt-2 hidden overflow-auto rounded-xl border border-[#E2E8F0] bg-white lg:block">
        <table className="w-full min-w-[1280px] text-left text-sm">
          <thead className="bg-[#F8FAFC] text-xs">
            <tr>
              <th className="p-2">구분</th><th>품목</th><th>규격</th><th>수량</th><th>단위</th><th>단가</th><th>비고</th><th className="min-w-28 whitespace-nowrap text-right">공급가액</th><th className="min-w-24 whitespace-nowrap text-right">세액</th><th />
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const amount = line.kind === 'reference' ? 0 : lineAmount(priced[index].quantity, priced[index].unitPrice);
              const tax = vatMode === 'exclusive' ? Math.round(amount * 0.1) : 0;
              return (
                <Fragment key={index}>
                  <tr key={`${index}-row`} className="border-t border-[#E2E8F0]">
                    <td className="p-1">
                      <select aria-label="합산 구분" value={line.kind} onChange={(event) => update(index, { kind: event.target.value as SettlementKind })} className="h-11 rounded border border-[#E2E8F0] px-1 text-xs">
                        <option value="billable">합산</option>
                        <option value="lump">일괄</option>
                        <option value="reference">참고</option>
                      </select>
                    </td>
                    {fields(line, index).map((field) => <td key={field.key} className="p-1">{field}</td>)}
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{formatWon(amount)}</td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">{formatWon(tax)}</td>
                    <td className="p-1 text-xs whitespace-nowrap">
                      <button type="button" className="mr-1 font-bold" onClick={() => move(index, -1)}>위</button>
                      <button type="button" className="mr-1 font-bold" onClick={() => move(index, 1)}>아래</button>
                      <button type="button" className="mr-1 font-bold" onClick={() => setLines([...lines.slice(0, index + 1), { ...line }, ...lines.slice(index + 1)])}>복제</button>
                      <button type="button" className="font-bold text-[#B91C1C]" onClick={() => setLines(lines.filter((_, lineIndex) => lineIndex !== index))}>삭제</button>
                    </td>
                  </tr>
                  {line.measure && <tr key={`${index}-measure`} className="border-t border-[#F1F5F9] bg-[#F8FAFC]"><td colSpan={10} className="p-2">{measureFields(line, index)}</td></tr>}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="space-y-3 lg:hidden">
        {lines.map((line, index) => {
          const amount = line.kind === 'reference' ? 0 : lineAmount(priced[index].quantity, priced[index].unitPrice);
          return (
            <article key={index} className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
              <select aria-label="합산 구분" value={line.kind} onChange={(event) => update(index, { kind: event.target.value as SettlementKind })} className="mb-2 h-11 w-full rounded border border-[#E2E8F0] text-sm">
                <option value="billable">합산</option>
                <option value="lump">일괄 계약</option>
                <option value="reference">참고 물량</option>
              </select>
              {measureFields(line, index)}
              <div className="mt-2 grid grid-cols-1 gap-2">{fields(line, index)}</div>
              <p className="mt-2 text-sm font-black">공급가액 {formatWon(amount)}</p>
              <div className="mt-2 flex gap-2 text-xs font-bold">
                <button type="button" onClick={() => setLines([...lines.slice(0, index + 1), { ...line }, ...lines.slice(index + 1)])}>복제</button>
                <button type="button" className="text-[#B91C1C]" onClick={() => setLines(lines.filter((_, lineIndex) => lineIndex !== index))}>삭제</button>
              </div>
            </article>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="h-11 rounded-full border bg-white px-3 text-xs font-bold" onClick={() => setLines([...lines, { ...emptyLine(), unitPrice }])}>행 추가</button>
        <button type="button" className="h-11 rounded-full border bg-white px-3 text-xs font-bold" onClick={() => addQuick(QUICK[8])}>일괄 계약금액</button>
        <button type="button" className="h-11 rounded-full border bg-white px-3 text-xs font-bold" onClick={() => setAdjustment(String(-(money.base % 10)))}>10원 절사</button>
        <label className="text-xs font-bold">부가세
          <select value={vatMode} onChange={(event) => setVatMode(event.target.value as VatMode)} className="ml-1 h-11 rounded border bg-white px-2">
            <option value="exclusive">별도</option>
            <option value="inclusive">포함</option>
            <option value="none">없음</option>
          </select>
        </label>
        <label className="text-xs font-bold">조정금액
          <input aria-label="조정금액" inputMode="numeric" value={adjustment} onChange={(event) => setAdjustment(event.target.value.replace(/[^0-9-]/g, ''))} className="ml-1 h-11 w-28 rounded border px-2 text-right" />
        </label>
      </div>
      <textarea aria-label="정산 메모" value={memo} onChange={(event) => setMemo(event.target.value)} placeholder="정산 메모" className="mt-3 min-h-16 w-full rounded-xl border border-[#E2E8F0] p-2 text-sm" />
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-2xl border border-[#E2E8F0] bg-white p-3 text-sm shadow lg:sticky lg:bottom-3 lg:grid-cols-4">
        <p>공급가액 <b>{formatWon(money.supply)}</b></p>
        <p>부가세 <b>{formatWon(money.vat)}</b></p>
        <p>조정금액 <b>{formatWon(money.adjustment)}</b></p>
        <p>최종 정산금액 <b>{formatWon(money.total)}</b></p>
      </div>
      {message && <p className="mt-2 text-sm font-bold">{message}</p>}
      <div className="mt-3 flex gap-2">
        <button type="button" disabled={pending} onClick={() => void save('draft')} className="h-12 flex-1 rounded-full border bg-white text-sm font-bold disabled:opacity-60">{pending ? '저장 중' : '임시 저장'}</button>
        <button type="button" disabled={pending} onClick={() => void save('confirmed')} className="h-12 flex-1 rounded-full bg-[#15803D] text-sm font-black text-white disabled:opacity-60">{pending ? '저장 중' : '정산 저장'}</button>
      </div>
    </div>
  );
}
