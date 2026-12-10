import { formatKst, formatTemps, WeatherIcon } from '@/components/weather/WeatherIcon';
import { AdminWeatherPoint } from '@/lib/weather/types';

export default function JobWeather({ point }: { point: AdminWeatherPoint | undefined }) {
  if (!point || (!point.daily && point.hours.length === 0 && !point.note)) return null;

  return (
    <div className="mt-3 rounded-2xl border border-white/10 bg-[#0F172A] p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-bold text-[#4ADE80]">기상예보</p>
        {point.issuedAt && <p className="text-[10px] text-white/40">발표 {formatKst(point.issuedAt)}</p>}
      </div>
      {point.region && <p className="mt-1 text-[11px] text-white/45">기준 지역 {point.region}</p>}
      {point.daily && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white">
          <span className="inline-flex items-center gap-1 font-bold">
            <WeatherIcon kind={point.daily.icon} />
            {point.daily.label}
          </span>
          {formatTemps(point.daily.tmin, point.daily.tmax) && <span>{formatTemps(point.daily.tmin, point.daily.tmax)}</span>}
          {point.daily.pop !== null && <span className="text-white/70">강수확률 {point.daily.pop}%</span>}
        </div>
      )}
      {point.daily?.tempZone && (
        <p className="mt-1 text-[11px] text-white/40">중기기온 구역 {point.daily.tempZone} · {point.daily.source}</p>
      )}
      {point.advisories.length > 0 && (
        <ul className="mt-2 space-y-1">
          {point.advisories.map((item) => (
            <li key={item.code} className="rounded-xl bg-[#FACC15]/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#FDE68A]">
              <span className="font-black">{item.label}</span> {item.detail}
            </li>
          ))}
        </ul>
      )}
      {point.hours.length > 0 && (
        <div className="mt-2 max-h-52 space-y-1 overflow-y-auto">
          {point.hours.map((hour) => (
            <div key={hour.time} className="grid grid-cols-[3.2rem_1fr] gap-2 text-[11px] text-white/75">
              <span className="font-bold text-white">{hour.time}</span>
              <span className="flex flex-wrap gap-x-2">
                <span className="inline-flex items-center gap-1">
                  <WeatherIcon kind={hour.icon} className="h-3 w-3" />
                  {hour.label}
                </span>
                {hour.temp !== null && <span>{hour.temp}°</span>}
                {hour.pop !== null && <span>강수 {hour.pop}%</span>}
                {hour.pcp && <span>강수량 {hour.pcp}</span>}
                {hour.sno && <span>적설 {hour.sno}</span>}
                {hour.reh !== null && <span>습도 {hour.reh}%</span>}
                {hour.wsd !== null && <span>풍속 {hour.wsd}m/s</span>}
              </span>
            </div>
          ))}
        </div>
      )}
      {point.note && <p className="mt-2 text-[11px] leading-relaxed text-white/45">{point.note}</p>}
      <p className="mt-2 text-[10px] leading-relaxed text-white/35">
        기상청 예보를 참고한 안내입니다. 일정은 자동으로 바뀌거나 취소되지 않습니다.
      </p>
    </div>
  );
}
