import { Activity } from 'lucide-react';
import { formatBytes, formatDuration } from '../utils/format';

export function ServicesPanel({ pm2Services = [], ports = [] }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Activity className="h-4 w-4 text-emerald-400" /> PM2 Services
        </h2>
        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-xs text-zinc-300">
          {pm2Services.length} services
        </span>
      </div>

      <div className="max-h-72 overflow-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-white/10 text-xs uppercase text-zinc-400">
              <th className="py-2 pr-3">Service</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 pr-3">PID</th>
              <th className="py-2 pr-3">CPU</th>
              <th className="py-2 pr-3">RAM</th>
              <th className="py-2 pr-3">Uptime</th>
              <th className="py-2">Restarts</th>
            </tr>
          </thead>
          <tbody>
            {pm2Services.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-5 text-center text-xs text-zinc-400">
                  ยังไม่มี PM2 service หรือยังไม่ได้รัน pm2
                </td>
              </tr>
            ) : (
              pm2Services.map((svc) => (
                <tr key={svc.name} className="border-b border-white/5 font-mono text-xs">
                  <td className="py-2.5 pr-3 font-medium text-zinc-100">{svc.name}</td>
                  <td className="py-2.5 pr-3">
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      svc.status === 'online'
                        ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                        : 'border-rose-400/30 bg-rose-400/10 text-rose-300'
                    }`}>
                      {svc.status}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3 text-zinc-300">{svc.pid || '-'}</td>
                  <td className="py-2.5 pr-3 text-zinc-300">{svc.cpuPercent}%</td>
                  <td className="py-2.5 pr-3 text-zinc-300">{formatBytes(svc.memoryBytes)}</td>
                  <td className="py-2.5 pr-3 text-zinc-300">{formatDuration(svc.uptimeSeconds)}</td>
                  <td className="py-2.5 text-zinc-300">{svc.restarts}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {ports.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          <span className="text-xs text-zinc-400">Listening Ports:</span>
          {ports.map((p) => (
            <span
              key={p.port}
              className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 font-mono text-xs text-emerald-300"
            >
              :{p.port}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
