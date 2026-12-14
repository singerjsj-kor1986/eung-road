'use client';

import { useEffect, useRef, useState } from 'react';

interface FixPoint {
  latitude: number;
  longitude: number;
  accuracy: number | null;
}

interface NaverLatLng {
  lat: () => number;
  lng: () => number;
}

interface NaverMapsApi {
  maps: {
    LatLng: new (latitude: number, longitude: number) => NaverLatLng;
    Map: new (element: HTMLElement, options: object) => { setCenter: (position: NaverLatLng) => void };
    Marker: new (options: object) => { getPosition: () => NaverLatLng };
    Circle: new (options: object) => unknown;
    Event: { addListener: (target: object, name: string, handler: () => void) => void };
  };
}

declare global {
  interface Window {
    naver?: NaverMapsApi;
    eungNaverMapReady?: () => void;
    navermap_authFailure?: () => void;
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_NAVER_MAP_CLIENT_ID?.trim() ?? '';
let mapLoader: Promise<void> | null = null;

function loadNaverMaps(clientId: string): Promise<void> {
  if (window.naver?.maps) return Promise.resolve();
  if (!mapLoader) {
    mapLoader = new Promise((resolve, reject) => {
      window.eungNaverMapReady = () => resolve();
      window.navermap_authFailure = () => reject(new Error('auth'));
      const script = document.createElement('script');
      script.async = true;
      script.src = `https://oapi.map.naver.com/openapi/v3/maps.js?ncpKeyId=${encodeURIComponent(clientId)}&callback=eungNaverMapReady`;
      script.onerror = () => reject(new Error('load'));
      document.head.appendChild(script);
    });
  }
  return mapLoader;
}

function zoomFor(accuracy: number | null): number {
  if (accuracy == null) return 16;
  if (accuracy <= 10) return 18;
  if (accuracy <= 20) return 17;
  return 16;
}

export function hasNaverMapKey(): boolean {
  return Boolean(CLIENT_ID);
}

/** 측정 지점의 오차 원과 이동 가능한 핀. 지도 타일이나 검색 결과는 저장하지 않습니다. */
export default function NaverFixMap({ origin, onMove }: { origin: FixPoint; onMove: (latitude: number, longitude: number) => void }) {
  const frame = useRef<HTMLDivElement>(null);
  const onMoveRef = useRef(onMove);
  const [failed, setFailed] = useState(false);
  onMoveRef.current = onMove;

  useEffect(() => {
    if (!CLIENT_ID || !frame.current) return;
    let cancelled = false;
    loadNaverMaps(CLIENT_ID).then(() => {
      if (cancelled || !frame.current || !window.naver?.maps) return;
      const maps = window.naver.maps;
      const center = new maps.LatLng(origin.latitude, origin.longitude);
      const map = new maps.Map(frame.current, { center, zoom: zoomFor(origin.accuracy) });
      const marker = new maps.Marker({ position: center, map, draggable: true });
      if (origin.accuracy != null && origin.accuracy > 0) {
        new maps.Circle({
          map,
          center,
          radius: origin.accuracy,
          fillColor: '#22C55E',
          fillOpacity: 0.18,
          strokeColor: '#15803D',
          strokeWeight: 1,
        });
      }
      maps.Event.addListener(marker, 'dragend', () => {
        const position = marker.getPosition();
        onMoveRef.current(position.lat(), position.lng());
      });
    }).catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      if (frame.current) frame.current.replaceChildren();
    };
  }, [origin.latitude, origin.longitude, origin.accuracy]);

  if (!CLIENT_ID) return null;
  if (failed) {
    return <p className="text-xs leading-relaxed text-[#FDE68A]">지도를 열지 못했습니다. 측정된 좌표는 위치 확정으로 저장할 수 있습니다.</p>;
  }
  return <div ref={frame} className="h-52 w-full overflow-hidden rounded-xl" aria-label="위치 보정 지도" />;
}
