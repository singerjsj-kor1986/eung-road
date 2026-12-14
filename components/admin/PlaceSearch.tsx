'use client';

import { useState } from 'react';

interface AddressHit {
  title: string;
  roadAddress: string;
  address: string;
}

export default function PlaceSearch({ onUse }: { onUse: (address: string) => void }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<AddressHit[]>([]);
  const [notice, setNotice] = useState('');
  const [searching, setSearching] = useState(false);

  const search = async () => {
    const keyword = query.trim();
    if (!keyword) {
      setNotice('도로명 또는 지번을 입력하세요.');
      setItems([]);
      return;
    }
    setSearching(true);
    setNotice('');
    try {
      const response = await fetch(`/api/admin/places?q=${encodeURIComponent(keyword)}`);
      const data = await response.json();
      if (!response.ok) {
        setItems([]);
        setNotice(data.error ?? '검색에 실패했습니다. 주소는 직접 입력할 수 있습니다.');
        return;
      }
      const next = Array.isArray(data.items) ? (data.items as AddressHit[]).slice(0, 5) : [];
      setItems(next);
      setNotice(next.length === 0 ? '검색 결과가 없습니다. 주소는 직접 입력할 수 있습니다.' : '');
    } catch {
      setItems([]);
      setNotice('검색에 실패했습니다. 주소는 직접 입력할 수 있습니다.');
    } finally {
      setSearching(false);
    }
  };

  const choose = (address: string) => {
    onUse(address);
    setItems([]);
    setNotice('주소를 입력했습니다. 상세 위치는 아래에 직접 입력하세요.');
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0F172A] px-3 py-2.5 text-base text-white outline-none focus:border-[#22C55E]"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void search();
            }
          }}
          placeholder="도로명 또는 지번"
          aria-label="주소 검색"
        />
        <button
          type="button"
          onClick={() => void search()}
          disabled={searching}
          className="shrink-0 rounded-xl bg-[#22C55E] px-3 py-2.5 text-sm font-black text-[#020617] disabled:opacity-60"
        >
          {searching ? '검색 중' : '검색'}
        </button>
      </div>
      {notice && <p className="text-xs leading-relaxed text-white/70">{notice}</p>}
      {items.length > 0 && (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={`${item.roadAddress}-${item.address}-${index}`} className="rounded-xl border border-white/10 p-2.5">
              {item.title && <p className="text-sm font-black leading-snug">{item.title}</p>}
              {item.roadAddress && <p className="mt-1 text-xs leading-relaxed text-white/80">도로명 {item.roadAddress}</p>}
              {item.address && <p className="mt-1 text-xs leading-relaxed text-white/60">지번 {item.address}</p>}
              <div className="mt-2 flex gap-2">
                {item.roadAddress && (
                  <button type="button" className="rounded-lg border border-[#22C55E] px-2.5 py-1.5 text-[11px] font-bold text-[#86EFAC]" onClick={() => choose(item.roadAddress)}>
                    도로명 입력
                  </button>
                )}
                {item.address && item.address !== item.roadAddress && (
                  <button type="button" className="rounded-lg border border-white/15 px-2.5 py-1.5 text-[11px] font-bold" onClick={() => choose(item.address)}>
                    지번 입력
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
