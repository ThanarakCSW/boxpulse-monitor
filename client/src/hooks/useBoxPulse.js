import { useCallback, useEffect, useRef, useState } from 'react';
import { boxpulseApi } from '../services/boxpulseApi';

export function useBoxPulse(intervalMs) {
  const [overview, setOverview] = useState(null);
  const [packages, setPackages] = useState({ aptPackages: [], npmGlobal: [], localBins: [] });
  const [error, setError] = useState(null);
  const [loadingPkgs, setLoadingPkgs] = useState(false);
  const [isTabVisible, setIsTabVisible] = useState(
    () => (typeof document === 'undefined' ? true : !document.hidden)
  );

  const overviewAbortRef = useRef(null);

  const abortInFlightOverview = useCallback(() => {
    if (overviewAbortRef.current) {
      overviewAbortRef.current.abort();
      overviewAbortRef.current = null;
    }
  }, []);

  const refreshOverview = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    abortInFlightOverview();
    const controller = new AbortController();
    overviewAbortRef.current = controller;

    try {
      const data = await boxpulseApi.getOverview(controller.signal);
      setOverview(data);
      setError(null);
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      setError(err.message || 'Connection failed');
    } finally {
      if (overviewAbortRef.current === controller) {
        overviewAbortRef.current = null;
      }
    }
  }, [abortInFlightOverview]);

  const refreshPackages = useCallback(async (force = false) => {
    if (typeof document !== 'undefined' && document.hidden) return;
    setLoadingPkgs(true);
    try {
      const data = await boxpulseApi.getPackages(force);
      setPackages(data);
    } catch {
      // Keep last known package state on transient errors
    } finally {
      setLoadingPkgs(false);
    }
  }, []);

  // Pause polling when tab is hidden or minimized; resume immediately when visible
  useEffect(() => {
    const handleVisibilityChange = () => {
      const visible = !document.hidden;
      setIsTabVisible(visible);
      if (!visible) {
        abortInFlightOverview();
      } else {
        refreshOverview();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      abortInFlightOverview();
    };
  }, [abortInFlightOverview, refreshOverview]);

  // Initial load on mount (only when tab is visible)
  useEffect(() => {
    if (isTabVisible) {
      refreshOverview();
      refreshPackages(false);
    }
  }, [isTabVisible, refreshOverview, refreshPackages]);

  // Polling timer runs ONLY when tab is visible and intervalMs > 0
  useEffect(() => {
    if (!isTabVisible || !intervalMs || intervalMs <= 0) return undefined;
    const id = setInterval(refreshOverview, intervalMs);
    return () => clearInterval(id);
  }, [isTabVisible, intervalMs, refreshOverview]);

  return {
    overview,
    packages,
    error,
    loadingPkgs,
    isPollingActive: isTabVisible && intervalMs > 0,
    isTabVisible,
    refreshOverview,
    refreshPackages,
  };
}
