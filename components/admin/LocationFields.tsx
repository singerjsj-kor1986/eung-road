'use client';

import { useState } from 'react';
import { accuracyGrade, formatCoordinate, inKorea } from '@/lib/admin/geo';
import PlaceSearch from '@/components/admin/PlaceSearch';
import NaverFixMap, { hasNaverMapKey } from '@/components/admin/NaverFixMap';
import { naverDirectionsUrl, naverMapOpenUrl } from '@/lib/admin/naverMap';

interface Measured {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

const inputClass =
  'w-full rounded-xl border border-white/10 bg-[#0F172A] px-3 py-2.5 text-base text-white outline-none focus:border-[#22C55E]';

export default function LocationFields({
  address,
  detail,
  latitude,
  longitude,
  accuracy,
  mapUrl,
  siteName,
  onAddress,
  onDetail,
  onConfirm,
  onClear,
  onMapUrl,
  onPasteMap,
}: {
  address: string;
  detail: string;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  mapUrl: string;
  siteName: string;
  onAddress: (value: string) => void;
  onDetail: (value: string) => void;
  onConfirm: (fix: Measured) => void;
  onClear: () => void;
  onMapUrl: (value: string) => void;
  onPasteMap: () => void;
}) {
  const [reading, setReading] = useState(false);
  const [draft, setDraft] = useState<Measured | null>(null);
  const [origin, setOrigin] = useState<Measured | null>(null);
  const [gpsNotice, setGpsNotice] = useState('');

  const measure = () => {
    if (!navigator.geolocation) {
      setGpsNotice('이 기기에서는 위치를 측정할 수 없습니다. 주소와 상세 위치를 직접 입력하세요.');
      return;
    }
    setReading(true);
    setGpsNotice('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const next = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
        };
        setDraft(next);
        setOrigin(next);
        setReading(false);
        if (!inKorea(next.latitude, next.longitude)) {
          setGpsNotice('한국 범위 밖의 위치입니다. 다시 측정하거나 주소를 직접 입력하세요.');
        }
      },
      (error) => {
        setReading(false);
        setGpsNotice(error.code === error.PERMISSION_DENIED
          ? '위치 권한이 거부되었습니다. 주소와 상세 위치를 직접 입력하세요.'
          : '위치를 받지 못했습니다. 주소와 상세 위치를 직접 입력하세요.');
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  };

  const shown = draft ?? (latitude != null && longitude != null ? { latitude, longitude, accuracy } : null);
  const mapOrigin = origin ?? (latitude != null && longitude != null ? { latitude, longitude, accuracy } : null);
  const query = [siteName, address, detail].filter(Boolean).join(' ');
  const openUrl = mapUrl || (query ? naverMapOpenUrl(query) : '');
  const directionsUrl = shown
    ? naverDirectionsUrl(query || '현장', String(shown.longitude), String(shown.latitude))
    : (query ? naverDirectionsUrl(query) : '');

  return (
    <div className="space-y-2">
      <PlaceSearch onUse={onAddress} />
      <label className="block space-y-1 text-xs font-bold text-white/55">
        주소
        <textarea className={`${inputClass} min-h-16`} value={address} onChange={(event) => onAddress(event.target.value)} placeholder="도로명 또는 지번" required />
      </label>
      <label className="block space-y-1 text-xs font-bold text-white/55">
        상세 위치
        <input className={inputClass} value={detail} maxLength={80} onChange={(event) => onDetail(event.target.value)} placeholder="동, 출입구, 층" />
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={measure} disabled={reading} className="flex-1 rounded-xl border border-white/15 px-3 py-2.5 text-sm font-black disabled:opacity-60">
          {reading ? '측정 중' : shown ? '위치 재측정' : '현재 위치 측정'}
        </button>
        {shown && (
          <button
            type="button"
            className="shrink-0 rounded-xl bg-[#22C55E] px-3 py-2.5 text-sm font-black text-[#020617]"
            onClick={() => {
              if (!inKorea(shown.latitude, shown.longitude)) {
                setGpsNotice('한국 범위 밖의 좌표는 저장할 수 없습니다.');
                return;
              }
              onConfirm(shown);
              setGpsNotice('위치를 확정했습니다. 현장 저장을 눌러야 기록됩니다.');
            }}
          >
            위치 확정
          </button>
        )}
      </div>
      {shown && (
        <div className="rounded-xl border border-white/10 px-3 py-2 text-xs leading-relaxed text-white/80">
          <p>위도 {formatCoordinate(shown.latitude)} · 경도 {formatCoordinate(shown.longitude)}</p>
          <p className="mt-1">
            {shown.accuracy == null
              ? '오차 반경 없음'
              : `오차 반경 ${Math.round(shown.accuracy)}m · ${accuracyGrade(shown.accuracy)}`}
          </p>
          {latitude != null && longitude != null && (
            <button type="button" className="mt-1 font-bold text-white/50" onClick={onClear}>확정 좌표 지우기</button>
          )}
        </div>
      )}
      {gpsNotice && <p className="text-xs leading-relaxed text-[#FDE68A]">{gpsNotice}</p>}
      {mapOrigin && hasNaverMapKey() && (
        <NaverFixMap
          origin={mapOrigin}
          onMove={(nextLatitude, nextLongitude) => setDraft({
            latitude: nextLatitude,
            longitude: nextLongitude,
            accuracy: origin?.accuracy ?? mapOrigin.accuracy,
          })}
        />
      )}
      {mapOrigin && !hasNaverMapKey() && (
        <p className="text-xs leading-relaxed text-white/50">핀 이동은 네이버 지도 인증키가 있으면 사용할 수 있습니다. 측정된 좌표는 위치 확정으로 저장할 수 있습니다.</p>
      )}
      <div>
        <div className="mb-1 flex items-center justify-between text-xs font-bold text-white/50">
          <span>지도 링크</span>
          <button type="button" onClick={onPasteMap} className="text-[#22C55E]">붙여넣기</button>
        </div>
        <input className={inputClass} value={mapUrl} onChange={(event) => onMapUrl(event.target.value)} placeholder="https://map.naver.com/..." />
      </div>
      {(openUrl || directionsUrl) && (
        <div className="flex flex-wrap gap-2">
          {openUrl && <a href={openUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">지도 열기</a>}
          {directionsUrl && <a href={directionsUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/10 px-2.5 py-2 text-[11px] font-bold">길찾기</a>}
        </div>
      )}
    </div>
  );
}
