import { WeatherIconKind } from '@/lib/weather/types';

const WEATHER_TONE: Record<'dark' | 'light', Record<WeatherIconKind, string>> = {
  dark: {
    clear: 'text-[#FACC15]',
    partly: 'text-slate-400',
    cloudy: 'text-slate-400',
    rain: 'text-[#60A5FA]',
    shower: 'text-[#60A5FA]',
    snow: 'text-white',
    sleet: 'text-[#E2E8F0]',
  },
  light: {
    clear: 'text-[#CA8A04]',
    partly: 'text-[#64748B]',
    cloudy: 'text-[#64748B]',
    rain: 'text-[#2563EB]',
    shower: 'text-[#2563EB]',
    snow: 'text-[#0284C7]',
    sleet: 'text-[#0369A1]',
  },
};

export function WeatherIcon({
  kind,
  className = 'h-4 w-4',
  tone = 'dark',
}: {
  kind: WeatherIconKind | null;
  className?: string;
  tone?: 'dark' | 'light';
}) {
  if (!kind) return null;
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className: `${WEATHER_TONE[tone][kind]} ${className}`,
    'aria-hidden': true,
  };

  if (kind === 'clear') {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    );
  }

  if (kind === 'snow') {
    return (
      <svg {...common}>
        <path d="M12 2v20M4 7l16 10M20 7L4 17" />
      </svg>
    );
  }

  return (
    <svg {...common}>
      <path d="M7 18h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.5-1.5A4 4 0 0 0 7 18z" />
      {kind === 'partly' && <path d="M16 5.5a3 3 0 0 1 2.2 2.2" />}
      {(kind === 'rain' || kind === 'shower' || kind === 'sleet') && <path d="M8 20l-1 2M12 20l-1 2M16 20l-1 2" />}
      {kind === 'sleet' && <path d="M10 21h2M14 22h2" />}
    </svg>
  );
}

export function formatTemps(tmin: number | null, tmax: number | null, compact = false): string | null {
  if (tmin === null && tmax === null) return null;
  if (tmin !== null && tmax !== null) return compact ? `${tmin}°/${tmax}°` : `${tmin}° / ${tmax}°`;
  const value = tmax ?? tmin;
  return `${value}°`;
}

export function TemperatureRange({
  tmin,
  tmax,
  className = '',
  tone = 'dark',
}: {
  tmin: number | null;
  tmax: number | null;
  className?: string;
  tone?: 'dark' | 'light';
}) {
  if (tmin === null && tmax === null) return null;
  const minClass = tone === 'light' ? 'text-[#0284C7]' : 'text-[#7DD3FC]';
  const maxClass = tone === 'light' ? 'text-[#DC2626]' : 'text-[#FCA5A5]';
  const splitClass = tone === 'light' ? 'text-[#94A3B8]' : 'text-white/35';
  return (
    <span className={`inline-flex items-baseline gap-0.5 whitespace-nowrap font-bold leading-none ${className}`}>
      {tmin !== null && <span className={minClass}>{tmin}°</span>}
      {tmin !== null && tmax !== null && <span className={splitClass}>/</span>}
      {tmax !== null && <span className={maxClass}>{tmax}°</span>}
    </span>
  );
}

export function formatKst(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}
