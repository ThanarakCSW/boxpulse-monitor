import { useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useBoxPulse } from './hooks/useBoxPulse';
import { KpiGrid } from './components/KpiGrid';
import { ServicesPanel } from './components/ServicesPanel';
import { StoragePanel } from './components/StoragePanel';
import { ProcessesPanel } from './components/ProcessesPanel';
import { PackagesPanel } from './components/PackagesPanel';

export default function App() {
  const [intervalMs, setIntervalMs] = useState(3000);
  const {
    overview,
    packages,
    error,
    loadingPkgs,
    isPollingActive,
    isTabVisible,
    refreshOverview,
    refreshPackages,
  } = useBoxPulse(intervalMs);

  const host = overview?.host || {};

  return (
    <div className="mx-auto max-w-7xl px-5 py-6 pb-14">
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight">
            <span
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                error
                  ? 'bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.65)]'
                  : isPollingActive
                    ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.65)]'
                    : 'bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.55)]'
              }`}
            />
            BoxPulse
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Tailscale / LAN Only
            </span>
            {!isPollingActive && (
              <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                {!isTabVisible ? 'พักการดึงข้อมูล (ซ่อนแท็บ)' : 'หยุดอัตโนมัติ'}
              </span>
            )}
          </h1>
          <div className="mt-1 font-mono text-xs text-zinc-400">
            {error
              ? `ไม่สามารถดึงข้อมูลได้ (${error})`
              : overview
                ? `${host.hostname} | ${host.platform} | Kernel ${host.kernel} | Node ${host.nodeVersion}`
                : 'กำลังโหลดข้อมูลระบบ...'}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={intervalMs}
            onChange={(e) => setIntervalMs(Number(e.target.value))}
            aria-label="Auto refresh interval"
            className="rounded-xl border border-white/10 bg-[#15171e] px-3 py-2 text-xs text-zinc-100 outline-none hover:border-white/25"
          >
            <option value={3000}>รีเฟรชทุก 3 วิ</option>
            <option value={10000}>รีเฟรชทุก 10 วิ</option>
            <option value={0}>หยุดอัตโนมัติ</option>
          </select>

          <button
            type="button"
            onClick={refreshOverview}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#15171e] px-3.5 py-2 text-xs font-medium text-zinc-100 hover:border-white/25"
          >
            <RefreshCw className="h-3.5 w-3.5" /> รีเฟรชตอนนี้
          </button>
        </div>
      </header>

      <KpiGrid overview={overview} />

      <section className="mb-5 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ServicesPanel pm2Services={overview?.pm2Services} ports={overview?.ports} />
        </div>
        <div className="lg:col-span-5">
          <StoragePanel storage={overview?.storage} />
        </div>
      </section>

      <ProcessesPanel processes={overview?.processes} />

      <PackagesPanel
        packages={packages}
        loading={loadingPkgs}
        onRefresh={() => refreshPackages(true)}
      />
    </div>
  );
}
