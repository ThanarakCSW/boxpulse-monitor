import { useMemo, useState } from 'react';
import { Package } from 'lucide-react';
import { formatBytes } from '../utils/format';

export function PackagesPanel({ packages, loading, onRefresh }) {
  const [tab, setTab] = useState('apt');
  const [query, setQuery] = useState('');

  const apt = packages?.aptPackages || [];
  const npm = packages?.npmGlobal || [];
  const bins = packages?.localBins || [];

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (tab === 'apt') {
      return apt.filter((x) => !q || x.name.toLowerCase().includes(q) || x.version.toLowerCase().includes(q));
    }
    if (tab === 'npm') {
      return npm.filter((x) => !q || x.name.toLowerCase().includes(q) || x.version.toLowerCase().includes(q));
    }
    return bins.filter((x) => !q || x.name.toLowerCase().includes(q));
  }, [tab, query, apt, npm, bins]);

  return (
    <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-[#13141a] to-[#0b0c10] p-5">
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Package className="mr-1 h-4 w-4 text-purple-400" />
          {[
            { id: 'apt', label: `Termux Packages (${apt.length})` },
            { id: 'npm', label: `NPM Global (${npm.length})` },
            { id: 'bin', label: `Local Binaries (${bins.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                tab === item.id
                  ? 'border-white bg-white text-[#050507]'
                  : 'border-white/10 bg-[#15171e] text-zinc-300 hover:border-white/25'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาแพ็กเกจ..."
            className="w-full rounded-xl border border-white/10 bg-[#050507] px-3 py-1.5 text-sm text-zinc-100 outline-none focus:border-sky-400 sm:w-56"
          />
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="rounded-xl border border-white/10 bg-[#15171e] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50"
          >
            {loading ? 'กำลังโหลด...' : 'โหลดรายการใหม่'}
          </button>
        </div>
      </div>

      <div className="max-h-80 overflow-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="sticky top-0 bg-[#101116] border-b border-white/10 text-xs uppercase text-zinc-400">
              <th className="py-2 pr-3">ชื่อ</th>
              <th className="py-2 pr-3">{tab === 'bin' ? 'ขนาด' : 'เวอร์ชัน'}</th>
              {tab === 'apt' && <th className="py-2">ขนาดติดตั้ง</th>}
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-5 text-center text-xs text-zinc-400">
                  ไม่พบรายการ
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => (
                <tr key={`${tab}-${row.name}`} className="border-b border-white/5 font-mono text-xs">
                  <td className="py-2 pr-3 font-medium text-zinc-100">{row.name}</td>
                  <td className="py-2 pr-3 text-zinc-300">
                    {tab === 'bin' ? formatBytes(row.sizeBytes) : row.version || '-'}
                  </td>
                  {tab === 'apt' && <td className="py-2 text-zinc-400">{formatBytes(row.sizeBytes)}</td>}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
