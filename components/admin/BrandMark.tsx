export default function BrandMark({ subtitle }: { subtitle?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="flex shrink-0 gap-1" aria-hidden="true">
        <span className="h-5 w-1 rounded-full bg-[#EF4444]" />
        <span className="h-5 w-1 rounded-full bg-[#FACC15]" />
        <span className="h-5 w-1 rounded-full bg-[#15803D]" />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-base font-black tracking-tight text-[#172B42]">이응도로안전</span>
        {subtitle && <span className="block truncate text-[11px] font-bold text-[#64748B]">{subtitle}</span>}
      </span>
    </div>
  );
}
