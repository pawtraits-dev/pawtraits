'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { BarChart3 } from 'lucide-react';
import { AdminSupabaseService } from '@/lib/admin-supabase';
import type { QrReport } from '@/lib/product-types';


const gbp = (p: number) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');

export default function QrReportPage() {
  const adminService = new AdminSupabaseService();
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [data, setData] = useState<QrReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true); setError(null);
    const result = await adminService.getQrReport(from, to);
    setLoading(false);
    if (!result.ok) { setError(result.error); return; }
    setData(result.data);
  }
  useEffect(() => { load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const totals = (data?.locations ?? []).reduce(
    (t, r) => ({ scans: t.scans + r.scans, orders: t.orders + r.orders, revenue: t.revenue + r.revenue_pence }),
    { scans: 0, orders: 0, revenue: 0 }
  );

  return (
    <div className="p-6 space-y-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><BarChart3 className="w-6 h-6" /> Sticker QR Report</h1>
        <p className="text-gray-600 mt-1">Scans of print stickers and the orders they led to (last scan within 30 days wins). Bot/link-preview hits are excluded.</p>
      </div>

      <div className="flex items-end gap-3">
        <label className="text-sm"><span className="text-xs text-gray-500">From</span><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="text-sm"><span className="text-xs text-gray-500">To</span><Input type="date" value={to} max={today} onChange={e => setTo(e.target.value)} /></label>
        <Button onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Update'}</Button>
      </div>

      {error && <div className="rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>}

      <div className="grid grid-cols-3 gap-4">
        {[['Scans', totals.scans.toString()], ['Orders', totals.orders.toString()], ['Revenue', gbp(totals.revenue)]].map(([k, v]) => (
          <Card key={k}><CardContent className="pt-6"><p className="text-xs text-gray-500">{k}</p><p className="text-2xl font-semibold">{v}</p></CardContent></Card>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-lg">By location</CardTitle></CardHeader>
        <CardContent>
          {!data?.locations.length ? <p className="text-gray-500 text-sm">No scans in this period.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b">
                <th className="py-2">Location</th><th className="text-right">Scans</th><th className="text-right">Visitors (daily)</th>
                <th className="text-right">Preview emails (opened)</th><th className="text-right">Orders</th><th className="text-right">Conversion</th><th className="text-right">Revenue</th>
              </tr></thead>
              <tbody>
                {data.locations.map(r => (
                  <tr key={r.location_code} className="border-b last:border-0">
                    <td className="py-2 font-mono">{r.location_code}</td>
                    <td className="text-right">{r.scans}</td>
                    <td className="text-right">{r.unique_visitors}</td>
                    <td className="text-right">{(r as any).preview_emails ?? 0} ({(r as any).preview_emails_opened ?? 0})</td>
                    <td className="text-right">{r.orders}</td>
                    <td className="text-right">{pct(r.orders, r.unique_visitors)}</td>
                    <td className="text-right">{gbp(r.revenue_pence)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Scans by breed</CardTitle></CardHeader>
        <CardContent>
          {!data?.byBreed?.length ? <p className="text-gray-500 text-sm">No scans in this period.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Breed</th><th className="text-right">Designs</th><th className="text-right">Scans</th><th className="text-right">Orders</th><th className="text-right">Conversion</th><th className="text-right">Card scans</th><th className="text-right">Card visitors</th></tr></thead>
              <tbody>
                {data.byBreed.map(r => (
                  <tr key={`${r.breed}|${r.animal ?? ''}`} className="border-b last:border-0">
                    <td className="py-2">{r.breed}{r.animal && <span className="ml-2 text-xs text-gray-500">{r.animal === 'cat' ? 'Cat' : r.animal === 'dog' ? 'Dog' : r.animal}</span>}</td>
                    <td className="text-right">{r.designs}</td>
                    <td className="text-right">{r.scans}</td>
                    <td className="text-right">{r.orders}</td>
                    <td className="text-right">{pct(r.orders, r.scans)}</td>
                    <td className="text-right">{r.card_scans ?? 0}</td>
                    <td className="text-right">{r.card_visitors ?? 0}</td>
                  </tr>
                ))}
                <tr className="font-medium">
                  <td className="py-2">Total</td>
                  <td className="text-right">{data.byBreed.reduce((n, r) => n + r.designs, 0)}</td>
                  <td className="text-right">{data.byBreed.reduce((n, r) => n + r.scans, 0)}</td>
                  <td className="text-right">{data.byBreed.reduce((n, r) => n + r.orders, 0)}</td>
                  <td className="text-right">{pct(data.byBreed.reduce((n, r) => n + r.orders, 0), data.byBreed.reduce((n, r) => n + r.scans, 0))}</td>
                  <td className="text-right">{data.byBreed.reduce((n, r) => n + (r.card_scans ?? 0), 0)}</td>
                  <td className="text-right"></td>
                </tr>
              </tbody>
            </table>
          )}
          {data?.cardScansMissing && <p className="mt-2 text-xs text-amber-700">Run db/migrations/2026-12-01-divider-scans.sql in Supabase to start counting divider card scans.</p>}
          {data?.cardScans?.truncated && <p className="mt-2 text-xs text-amber-700">Over 20,000 divider card scans in this period: only the first 20,000 are counted.</p>}
          {data?.scansTruncated && <p className="mt-2 text-xs text-amber-700">Over 20,000 scans in this period: only the first 20,000 are counted. Choose a shorter period for exact totals.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Divider card scans by breed</CardTitle></CardHeader>
        <CardContent>
          {data?.cardScansMissing ? <p className="text-gray-500 text-sm">Run db/migrations/2026-12-01-divider-scans.sql in Supabase to start counting divider card scans.</p>
            : !data?.cardScans?.byBreed?.length ? <p className="text-gray-500 text-sm">No divider card scans in this period.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-2">Breed</th><th className="text-right">Card scans</th><th className="text-right">Visitors</th><th className="text-right">Last scanned</th><th></th></tr></thead>
              <tbody>
                {data.cardScans.byBreed.map(r => (
                  <tr key={r.breed_id ?? 'unknown'} className="border-b last:border-0">
                    <td className="py-2">{r.breed}{r.animal && <span className="ml-2 text-xs text-gray-500">{r.animal === 'cat' ? 'Cat' : r.animal === 'dog' ? 'Dog' : r.animal}</span>}</td>
                    <td className="text-right">{r.scans}</td>
                    <td className="text-right">{r.visitors}</td>
                    <td className="text-right whitespace-nowrap">{r.last_at ? new Date(r.last_at).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                    <td className="text-right whitespace-nowrap">
                      {r.breed_id && <a href={`/browse?type=${r.animal === 'cat' ? 'cats' : 'dogs'}&breed=${r.breed_id}`} target="_blank" rel="noopener noreferrer" className="text-purple-700 hover:underline">View breed ↗</a>}
                    </td>
                  </tr>
                ))}
                <tr className="font-medium">
                  <td className="py-2">Total</td>
                  <td className="text-right">{data.cardScans.total}</td>
                  <td></td><td></td><td></td>
                </tr>
              </tbody>
            </table>
          )}
          {data?.cardScans?.truncated && <p className="mt-2 text-xs text-amber-700">Over 20,000 divider card scans in this period: only the first 20,000 are counted.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Most scanned images</CardTitle></CardHeader>
        <CardContent>
          {!data?.topImages.length ? <p className="text-gray-500 text-sm">No scans in this period.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-gray-500 border-b"><th className="py-2 w-16"></th><th>Design</th><th>Breed</th><th className="text-right">Scans</th><th className="text-right">Orders</th><th></th></tr></thead>
              <tbody>
                {data.topImages.map(r => (
                  <tr key={r.stock_ref} className="border-b last:border-0 align-middle">
                    <td className="py-2">
                      {r.thumb
                        ? <img src={r.thumb} alt="" width={45} height={60} loading="lazy" className="h-[60px] w-[45px] rounded object-cover bg-gray-100" />
                        : <div className="h-[60px] w-[45px] rounded bg-gray-100" />}
                    </td>
                    <td className="py-2 pr-2">
                      <div className="font-medium">{r.title ?? <span className="text-red-600">Design missing</span>}</div>
                      <div className="font-mono text-xs text-gray-500">Ref {r.stock_ref}</div>
                    </td>
                    <td className="pr-2">{r.breed ?? <span className="text-gray-400">—</span>}{r.animal && <span className="ml-1 text-xs text-gray-500">({r.animal === 'cat' ? 'Cat' : r.animal === 'dog' ? 'Dog' : r.animal})</span>}</td>
                    <td className="text-right">{r.scans}</td>
                    <td className="text-right">{r.orders}</td>
                    <td className="text-right whitespace-nowrap">
                      {r.image_id && r.title && <a href={`/customise/${r.image_id}`} target="_blank" rel="noopener noreferrer" className="text-purple-700 hover:underline">View design ↗</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {data && data.topImages.length >= 50 && <p className="mt-2 text-xs text-gray-500">Showing the 50 most scanned designs. Scans by breed counts all of them.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
