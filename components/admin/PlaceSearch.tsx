'use client';

import { useState } from 'react';
import { naverDirectionsUrl, naverMapOpenUrl } from '@/lib/admin/naverMap';

interface PlaceItem {
  title: string;
  link: string;
  category: string;
  description: string;
  address: string;
  roadAddress: string;
  mapx: string;
  mapy: string;
}

function plainText(value: string): string {
  return value.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
  } catch {
    return null;
  }
  return null;
}

function HighlightedTitle({ title }: { title: string }) {
  const escaped = title
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;(\/?)b&gt;/gi, '<$1b>');
  return <span dangerouslySetInnerHTML={{ __html: escaped }} />;
}

export default function PlaceSearch() {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<PlaceItem[]>([]);
  const [notice, setNotice] = useState('');
  const [searching, setSearching] = useState(false);

  const search = async () => {
    const keyword = query.trim();
    if (!keyword) {
      setNotice('건물명, 아파트명, 학교명, 업체명을 입력하세요.');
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
        setNotice(data.error ?? '검색에 실패했습니다. 현장명과 주소는 직접 입력할 수 있습니다.');
        return;
      }
      const next = Array.isArray(data.items) ? (data.items as PlaceItem[]).slice(0, 5) : [];
      setItems(next);
      setNotice(next.length === 0 ? '검색 결과가 없습니다. 현장명과 주소는 직접 입력할 수 있습니다.' : '');
    } catch {
      setItems([]);
      setNotice('검색에 실패했습니다. 현장명과 주소는 직접 입력할 수 있습니다.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-[#0F172A] p-3">
      <div>
        <p className="text-xs font-black text-[#22C55E]">네이버 장소 검색</p>
        <p className="mt-1 text-[11px] leading-relaxed text-white/45">
          검색 결과는 이 화면에만 보여 줍니다. 장소명, 주소, 좌표는 현장 입력란이나 데이터베이스에 복사하지 않습니다. 현장 정보는 아래에 직접 입력하고, 지도 링크는 직접 붙여 넣으세요.
        </p>
      </div>
      <div className="flex gap-2">
        <input
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#020617] px-3 py-3 text-sm text-white outline-none focus:border-[#22C55E]"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void search();
            }
          }}
          placeholder="건물, 아파트, 학교, 업체명"
          aria-label="네이버 장소 검색"
        />
        <button
          type="button"
          onClick={() => void search()}
          disabled={searching}
          className="shrink-0 rounded-xl bg-[#22C55E] px-3 py-3 text-sm font-black text-[#020617] disabled:opacity-60"
        >
          {searching ? '검색 중' : '검색'}
        </button>
      </div>
      {notice && <p className="text-xs leading-relaxed text-white/70">{notice}</p>}
      {items.length > 0 && (
        <ol className="space-y-2">
          {items.map((item, index) => {
            const name = plainText(item.title);
            const address = item.roadAddress || item.address;
            const mapQuery = [name, address].filter(Boolean).join(' ');
            const original = safeHttpUrl(item.link);
            return (
              <li key={`${name}-${index}`} className="rounded-xl border border-white/10 p-3">
                <p className="text-sm font-black leading-snug">
                  <HighlightedTitle title={item.title} />
                </p>
                {item.category && <p className="mt-1 text-[11px] text-white/45">{item.category}</p>}
                {address && <p className="mt-1 text-xs leading-relaxed text-white/75">{address}</p>}
                {item.description && <p className="mt-1 text-[11px] leading-relaxed text-white/50">{item.description}</p>}
                <p className="mt-2 text-[11px] text-white/40">
                  출처: 네이버 지역검색
                  {original && (
                    <>
                      {' · '}
                      <a href={original} target="_blank" rel="noopener noreferrer" className="font-bold text-[#93C5FD]">
                        원본 보기
                      </a>
                    </>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <a
                    href={naverMapOpenUrl(mapQuery)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold"
                  >
                    지도 열기
                  </a>
                  <a
                    href={naverDirectionsUrl(name || mapQuery, item.mapx, item.mapy)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold"
                  >
                    길찾기
                  </a>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
