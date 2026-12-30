import { useMemo, useState } from 'react';
import { Terminal } from 'lucide-react';
import { formatBytes } from '../utils/format';

export function ProcessesPanel({ processes = [] }) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return processes;
    return processes.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.command.toLowerCase().includes(q) ||
        String(p.pid).includes(q)
    );
  }, [processes, query]);

  return (
    <section className="mb-5 rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Terminal className="h-4 w-4 text-emerald-400" /> Running Processes (Termux)
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-xs text-zinc-300">
            {filtered.length} / {processes.length}
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหา process (เช่น nginx, node, sshd)..."
            className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-1.5 text-sm text-zinc-100 outline-none focus:border-sky-400 sm:w-64"
          />
        </div>
      </div>

      <div className="max-h-80 overflow-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="sticky top-0 bg-[#101116] border-b border-white/10 text-xs uppercase text-zinc-400">
              <th className="py-2 pr-3">PID</th>
              <th className="py-2 pr-3">ชื่อ</th>
              <th className="py-2 pr-3">CPU %</th>
              <th className="py-2 pr-3">RAM</th>
              <th className="py-2 pr-3">Elapsed</th>
              <th className="py-2">Command</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-5 text-center text-xs text-zinc-400">
                  ไม่พบ process ที่ตรงกับคำค้น
                </td>
              </tr>
            ) : (
              filtered.map((p) => (
                <tr key={p.pid} className="border-b border-white/5 font-mono text-xs">
                  <td className="py-2 pr-3 text-zinc-300">{p.pid}</td>
                  <td className="py-2 pr-3 font-medium text-zinc-100">{p.name}</td>
                  <td className="py-2 pr-3 text-zinc-300">{p.cpuPercent.toFixed(1)}%</td>
                  <td className="py-2 pr-3 text-zinc-300">{formatBytes(p.rssBytes)}</td>
                  <td className="py-2 pr-3 text-zinc-300">{p.elapsed || '-'}</td>
                  <td className="max-w-md truncate py-2 text-zinc-400" title={p.command}>
                    {p.command}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
