import { Cpu, MemoryStick, Thermometer, Clock } from 'lucide-react';
import { barColor, formatBytes, formatDuration } from '../utils/format';

export function KpiGrid({ overview }) {
  const cpu = overview?.cpu || {};
  const mem = overview?.memory || {};
  const temp = overview?.temperature || {};
  const host = overview?.host || {};

  const cpuPct = typeof cpu.percent === 'number' ? cpu.percent : 0;
  const memPct = typeof mem.percent === 'number' ? mem.percent : 0;

  const avgFreq = cpu.frequenciesMhz?.length
    ? ` • ${Math.round(cpu.frequenciesMhz.reduce((a, b) => a + b, 0) / cpu.frequenciesMhz.length)} MHz`
    : '';
  const loadStr = cpu.loadAvg?.length ? ` • Load ${cpu.loadAvg.join(', ')}` : '';
  const swapStr = mem.swapTotalBytes > 0
    ? ` • Swap ${formatBytes(mem.swapUsedBytes)}/${formatBytes(mem.swapTotalBytes)}`
    : '';

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-5">
      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
        <div className="flex items-center justify-between text-xs uppercase tracking-wider text-zinc-400">
          <span className="flex items-center gap-1.5"><Cpu className="h-3.5 w-3.5 text-sky-400" /> CPU</span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[11px] text-zinc-300">
            {cpu.source === 'system' ? 'System' : 'Termux Only'}
          </span>
        </div>
        <div className="mt-2 text-3xl font-bold tabular-nums">{overview ? `${cpuPct.toFixed(1)}%` : '-'}</div>
        <div className="mt-1 min-h-5 text-xs text-zinc-400">
          {overview ? `${cpu.cores || 4} Cores${avgFreq}${loadStr}` : '-'}
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className={`h-full rounded-full transition-all duration-300 ${barColor(cpuPct)}`} style={{ width: `${Math.min(100, cpuPct)}%` }} />
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
        <div className="flex items-center justify-between text-xs uppercase tracking-wider text-zinc-400">
          <span className="flex items-center gap-1.5"><MemoryStick className="h-3.5 w-3.5 text-purple-400" /> RAM</span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[11px] text-zinc-300">
            {overview ? formatBytes(mem.totalBytes) : '-'}
          </span>
        </div>
        <div className="mt-2 text-3xl font-bold tabular-nums">{overview ? `${memPct.toFixed(1)}%` : '-'}</div>
        <div className="mt-1 min-h-5 text-xs text-zinc-400">
          {overview ? `ใช้ไป ${formatBytes(mem.usedBytes)} / ว่าง ${formatBytes(mem.availableBytes)}${swapStr}` : '-'}
        </div>
        <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div className={`h-full rounded-full transition-all duration-300 ${barColor(memPct)}`} style={{ width: `${Math.min(100, memPct)}%` }} />
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
        <div className="flex items-center justify-between text-xs uppercase tracking-wider text-zinc-400">
          <span className="flex items-center gap-1.5"><Thermometer className="h-3.5 w-3.5 text-amber-400" /> ความร้อน</span>
          <span className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] ${
            temp.available
              ? temp.primaryCelsius >= 75
                ? 'border-amber-400/30 bg-amber-400/10 text-amber-300'
                : 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
              : 'border-amber-400/30 bg-amber-400/10 text-amber-300'
          }`}>
            {temp.available ? `${temp.zones.length} zones` : 'SELinux'}
          </span>
        </div>
        <div className="mt-2 text-3xl font-bold tabular-nums">
          {overview ? (temp.available && temp.primaryCelsius !== null ? `${temp.primaryCelsius} °C` : 'N/A') : '-'}
        </div>
        <div className="mt-1 min-h-5 text-xs text-zinc-400">
          {overview
            ? temp.available
              ? temp.zones.slice(0, 3).map((z) => `${z.type}: ${z.celsius}°C`).join(' • ')
              : temp.note
            : '-'}
        </div>
      </div>

      <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
        <div className="flex items-center justify-between text-xs uppercase tracking-wider text-zinc-400">
          <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-emerald-400" /> Uptime</span>
        </div>
        <div className="mt-2 text-3xl font-bold tabular-nums">
          {overview ? formatDuration(host.uptimeSeconds || 0) : '-'}
        </div>
        <div className="mt-1 min-h-5 text-xs text-zinc-400">
          {overview?.timestamp ? `อัปเดตล่าสุด ${new Date(overview.timestamp).toLocaleTimeString('th-TH')}` : '-'}
        </div>
      </div>
    </section>
  );
}
