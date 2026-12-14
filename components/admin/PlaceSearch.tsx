'use client';

import { useState } from 'react';

interface AddressHit {
  roadAddress: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
}

interface PlaceHit {
  title: string;
  roadAddress: string;
  address: string;
}

export interface AddressPick {
  address: string;
  latitude: number | null;
  longitude: number | null;
}

function coordinate(value: unknown): number | null {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function readAddress(item: unknown): AddressHit | null {
  if (!item || typeof item !== 'object') return null;
  const row = item as AddressHit;
  const roadAddress = typeof row.roadAddress === 'string' ? row.roadAddress : '';
  const address = typeof row.address === 'string' ? row.address : '';
  if (!roadAddress && !address) return null;
  return {
    roadAddress,
    address,
    latitude: coordinate(row.latitude),
    longitude: coordinate(row.longitude),
  };
}

function readPlace(item: unknown): PlaceHit | null {
  if (!item || typeof item !== 'object') return null;
  const row = item as PlaceHit;
  const title = typeof row.title === 'string' ? row.title : '';
  const roadAddress = typeof row.roadAddress === 'string' ? row.roadAddress : '';
  const address = typeof row.address === 'string' ? row.address : '';
  if (!title || (!roadAddress && !address)) return null;
  return { title, roadAddress, address };
}

export default function PlaceSearch({ onUse }: { onUse: (pick: AddressPick) => void }) {
  const [query, setQuery] = useState('');
  const [addresses, setAddresses] = useState<AddressHit[]>([]);
  const [places, setPlaces] = useState<PlaceHit[]>([]);
  const [notice, setNotice] = useState('');
  const [searching, setSearching] = useState(false);

  const clearResults = () => {
    setAddresses([]);
    setPlaces([]);
  };

  const search = async () => {
    const keyword = query.trim();
    if (!keyword) {
      setNotice('주소 또는 장소명을 입력하세요.');
      clearResults();
      return;
    }
    setSearching(true);
    setNotice('');
    try {
      const response = await fetch(`/api/admin/places?q=${encodeURIComponent(keyword)}`);
      const data = await response.json();
      if (!response.ok) {
        clearResults();
        setNotice(data.error ?? '검색에 실패했습니다. 주소는 직접 입력할 수 있습니다.');
        return;
      }
      const nextAddresses = Array.isArray(data.addresses)
        ? data.addresses.slice(0, 5).flatMap((item: unknown) => {
          const row = readAddress(item);
          return row ? [row] : [];
        })
        : [];
      const nextPlaces = Array.isArray(data.places)
        ? data.places.slice(0, 5).flatMap((item: unknown) => {
          const row = readPlace(item);
          return row ? [row] : [];
        })
        : [];
      setAddresses(nextAddresses);
      setPlaces(nextPlaces);
      setNotice(nextAddresses.length === 0 && nextPlaces.length === 0
        ? '검색 결과가 없습니다. 주소는 직접 입력할 수 있습니다.'
        : '');
    } catch {
      clearResults();
      setNotice('검색에 실패했습니다. 주소는 직접 입력할 수 있습니다.');
    } finally {
      setSearching(false);
    }
  };

  const choose = (address: string, latitude: number | null, longitude: number | null) => {
    onUse({ address, latitude, longitude });
    clearResults();
    setNotice('주소를 입력했습니다. 지도에서 핀을 확인한 뒤 필요하면 옮기세요.');
  };

  const choosePlace = async (address: string) => {
    setSearching(true);
    clearResults();
    try {
      const response = await fetch(`/api/admin/places?kind=address&q=${encodeURIComponent(address)}`);
      const data = await response.json().catch(() => null) as { addresses?: unknown } | null;
      const located = Array.isArray(data?.addresses)
        ? data.addresses.flatMap((item) => {
          const row = readAddress(item);
          return row?.latitude != null && row.longitude != null ? [row] : [];
        })[0]
        : undefined;
      choose(address, located?.latitude ?? null, located?.longitude ?? null);
    } catch {
      choose(address, null, null);
    } finally {
      setSearching(false);
    }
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
          placeholder="주소 또는 장소명 검색"
          aria-label="주소 또는 장소명 검색"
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
      {addresses.length > 0 && (
        <section className="space-y-2">
          <p className="text-xs font-black text-white/50">주소</p>
          <ul className="space-y-2">
            {addresses.map((item, index) => (
              <li key={`${item.roadAddress}-${item.address}-${index}`} className="space-y-1 rounded-xl border border-white/10 p-2.5">
                {item.roadAddress && (
                  <button type="button" className="block w-full rounded-lg px-1 py-1 text-left text-xs font-bold leading-relaxed text-white/80" onClick={() => choose(item.roadAddress, item.latitude, item.longitude)}>
                    도로명 {item.roadAddress}
                  </button>
                )}
                {item.address && item.address !== item.roadAddress && (
                  <button type="button" className="block w-full rounded-lg px-1 py-1 text-left text-xs leading-relaxed text-white/60" onClick={() => choose(item.address, item.latitude, item.longitude)}>
                    지번 {item.address}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {places.length > 0 && (
        <section className="space-y-2">
          <p className="text-xs font-black text-white/50">장소</p>
          <ul className="space-y-2">
            {places.map((item, index) => (
              <li key={`${item.title}-${item.roadAddress}-${index}`} className="space-y-1 rounded-xl border border-white/10 p-2.5">
                <p className="px-1 text-sm font-black leading-snug">{item.title}</p>
                {item.roadAddress && (
                  <button type="button" disabled={searching} className="block w-full rounded-lg px-1 py-1 text-left text-xs font-bold leading-relaxed text-white/80 disabled:opacity-60" onClick={() => void choosePlace(item.roadAddress)}>
                    도로명 {item.roadAddress}
                  </button>
                )}
                {item.address && item.address !== item.roadAddress && (
                  <button type="button" disabled={searching} className="block w-full rounded-lg px-1 py-1 text-left text-xs leading-relaxed text-white/60 disabled:opacity-60" onClick={() => void choosePlace(item.address)}>
                    지번 {item.address}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
