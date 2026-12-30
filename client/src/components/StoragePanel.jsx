import { HardDrive } from 'lucide-react';
import { barColor, formatBytes } from '../utils/format';

export function StoragePanel({ storage = [] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <HardDrive className="h-4 w-4 text-sky-400" /> Storage
        </h2>
        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-xs text-zinc-300">
          {storage.length} mounts
        </span>
      </div>

      {storage.length === 0 ? (
        <div className="py-6 text-center text-xs text-zinc-400">ไม่พบข้อมูลพื้นที่เก็บข้อมูล</div>
      ) : (
        <div className="space-y-3.5">
          {storage.map((m) => (
            <div key={`${m.filesystem}-${m.mount}`}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-xs">
                <span className="break-all font-medium text-zinc-200">{m.label}</span>
                <span className="whitespace-nowrap font-mono text-zinc-400">
                  {formatBytes(m.usedBytes)} / {formatBytes(m.totalBytes)} ({m.percent}% • ว่าง {formatBytes(m.availBytes)})
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div className={`h-full rounded-full transition-all duration-300 ${barColor(m.percent)}`} style={{ width: `${Math.min(100, m.percent)}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
