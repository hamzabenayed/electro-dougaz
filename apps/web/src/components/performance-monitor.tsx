'use client';
import { useCallback, useRef } from 'react';
import { useReportWebVitals } from 'next/web-vitals';
import { metricRoute, parseMetric } from '../lib/performance-metrics';

function Collector() {
  const context = useRef<{ route?: string; sampled: boolean; sent: number } | null>(null);
  const report = useCallback((metric: { name: string; value: number }) => {
    if (!context.current)
      context.current = {
        route: metricRoute(location.pathname),
        sampled: Math.random() < 0.1,
        sent: 0
      };
    const current = context.current;
    if (
      !current.sampled ||
      !current.route ||
      current.sent >= 10 ||
      navigator.doNotTrack === '1' ||
      (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl
    )
      return;
    const data = parseMetric({
      route: current.route,
      name: metric.name,
      value: metric.value,
      device: innerWidth < 768 ? 'mobile' : 'desktop'
    });
    if (!data) return;
    current.sent++;
    // No URL, query, metric ID, cookie, referrer or customer identifier is submitted.
    void fetch('/performance', {
      method: 'POST',
      body: JSON.stringify(data),
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true
    }).catch(() => {});
  }, []);
  useReportWebVitals(report);
  return null;
}
export function PerformanceMonitor() {
  return process.env.NEXT_PUBLIC_PERFORMANCE_MONITORING === 'true' ? <Collector /> : null;
}
