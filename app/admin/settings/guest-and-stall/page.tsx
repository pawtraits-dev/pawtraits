'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Settings } from 'lucide-react';
import { AdminSupabaseService } from '@/lib/admin-supabase';
import type { AppSettingsMap } from '@/lib/product-types';
import { DEFAULT_MULTIBUY_PRINT_MEDIA } from '@/lib/stall/multibuy';


export default function GuestAndStallSettingsPage() {
  const adminService = new AdminSupabaseService();
  const [settings, setSettings] = useState<AppSettingsMap | null>(null);
  const [draft, setDraft] = useState<Record<string, any>>({});
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  async function load() {
    const result = await adminService.getAppSettings();
    if (!result.ok) { setMsg({ type: 'err', text: result.error }); return; }
    setSettings(result.data);
    setDraft(Object.fromEntries(Object.entries(result.data).map(([k, v]) => [k, v.value])));
  }
  useEffect(() => { load(); }, []);

  /** Saves one setting and reloads the figures; true when it saved, false (with the error on screen) when it did not. */
  async function save(key: string, value: any): Promise<boolean> {
    setSaving(key); setMsg(null);
    const result = await adminService.updateAppSetting(key, value);
    setSaving(null);
    if (!result.ok) { setMsg({ type: 'err', text: result.error }); return false; }
    setMsg({ type: 'ok', text: 'Saved — takes effect within a minute.' });
    await load();
    return true;
  }

  const pounds = (p: number) => (p / 100).toFixed(2);

  if (!settings) return <div className="p-6">{msg ? <p className="text-red-600">{msg.text}</p> : 'Loading…'}</div>;

  return (
    <div className="p-6 space-y-6 max-w-3xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2"><Settings className="w-6 h-6" /> Guest & Stall Settings</h1>
        <p className="text-gray-600 mt-1">Controls for customers who haven’t signed up yet, and for “pay on your phone” stall sales.</p>
      </div>
      {msg && <div className={`rounded border px-4 py-2 text-sm ${msg.type === 'ok' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-700'}`}>{msg.text}</div>}

      <Card>
        <CardHeader><CardTitle className="text-lg">Free previews for guests</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex items-end gap-3">
            <label className="flex-1">
              <span className="font-medium">Previews per device per 24 hours</span>
              <p className="text-xs text-gray-500">Each preview is one AI generation (a real cost). Signed-in customers aren’t affected.</p>
              <Input type="number" min={0} value={draft.guest_preview_daily_limit ?? ''} onChange={e => setDraft({ ...draft, guest_preview_daily_limit: parseInt(e.target.value || '0', 10) })} />
            </label>
            <Button disabled={saving === 'guest_preview_daily_limit'} onClick={() => save('guest_preview_daily_limit', draft.guest_preview_daily_limit)}>Save</Button>
          </div>
          <div className="flex items-end gap-3">
            <label className="flex-1">
              <span className="font-medium">Backstop per IP address per 24 hours</span>
              <p className="text-xs text-gray-500">Keep this high — shoppers at a stall often share the same mobile network address.</p>
              <Input type="number" min={0} value={draft.guest_preview_ip_daily_limit ?? ''} onChange={e => setDraft({ ...draft, guest_preview_ip_daily_limit: parseInt(e.target.value || '0', 10) })} />
            </label>
            <Button disabled={saving === 'guest_preview_ip_daily_limit'} onClick={() => save('guest_preview_ip_daily_limit', draft.guest_preview_ip_daily_limit)}>Save</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">How Pawcasso paints a customer&rsquo;s pet</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <label className="block">
            <span className="font-medium">How Pawcasso paints a customer&rsquo;s pet</span>
            <p className="text-xs text-gray-500">Likeness first keeps the customer&rsquo;s pet&rsquo;s own markings, colours and age, and takes only the pose, setting and style from the design. Switch back to Classic if previews look worse.</p>
            <select className="mt-1 block w-full rounded border border-gray-300 px-3 py-2" disabled={saving === 'painting_prompt_version'}
              value={draft.painting_prompt_version === 'classic' ? 'classic' : 'likeness'}
              onChange={e => { setDraft({ ...draft, painting_prompt_version: e.target.value }); save('painting_prompt_version', e.target.value); }}>
              <option value="likeness">Likeness first (new)</option>
              <option value="classic">Classic (before 3 Dec 2026)</option>
            </select>
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">Stall: pay on your phone</CardTitle></CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div>
            <span className="font-medium">Ready-made print prices (£)</span>
            <div className="grid grid-cols-2 gap-3 mt-2 sm:grid-cols-4">
              {(['S', 'M', 'L', 'XL'] as const).map(s => (
                <label key={s}>
                  <span className="text-xs text-gray-500">{s === 'S' ? 'Small' : s === 'M' ? 'Medium' : s === 'L' ? 'Large' : 'Extra large'} ({s})</span>
                  <Input type="number" step="0.01" min={1}
                    value={draft.stall_prices_pence?.[s] ? pounds(draft.stall_prices_pence[s]) : ''}
                    onChange={e => setDraft({ ...draft, stall_prices_pence: { ...draft.stall_prices_pence, [s]: Math.round(parseFloat(e.target.value || '0') * 100) } })} />
                </label>
              ))}
            </div>
            <Button className="mt-2" disabled={saving === 'stall_prices_pence'} onClick={() => save('stall_prices_pence', draft.stall_prices_pence)}>Save prices</Button>
          </div>
          <div>
            <span className="font-medium">Multi-buy saving (prints, at the stall and online)</span>
            <p className="text-xs text-gray-500">Taken off the prints only; mugs, downloads and delivery stay full price. Not combined with referral or partner discounts: the customer gets whichever is bigger.</p>
            <p className="text-xs text-gray-500 mt-1">Stall prints count, and online prints too when ticked (foam prints, art paper, wood frames and acrylic blocks). Mugs, phone cases and downloads never count. Set both percentages to 0 to switch the saving off completely.</p>
            <div className="grid grid-cols-2 gap-3 mt-2">
              {([['2', '2 prints: save'], ['3', '3 or more prints: save']] as const).map(([k, label]) => (
                <label key={k}>
                  <span className="text-xs text-gray-500">{label}</span>
                  <span className="flex items-center gap-1">
                    <Input type="number" step="1" min={0} max={50}
                      value={draft.multibuy_pct?.[k] !== undefined ? draft.multibuy_pct[k] : ''}
                      onChange={e => setDraft({ ...draft, multibuy_pct: { ...draft.multibuy_pct, [k]: Math.round(parseFloat(e.target.value || '0')) } })} />
                    <span>%</span>
                  </span>
                </label>
              ))}
            </div>
            <label className="mt-3 block">
              <span className="text-xs text-gray-500">Most it can save (£, 0 = no limit)</span>
              <Input type="number" step="0.01" min={0}
                value={draft.multibuy_cap_pence !== undefined ? pounds(draft.multibuy_cap_pence) : ''}
                onChange={e => setDraft({ ...draft, multibuy_cap_pence: Math.round(parseFloat(e.target.value || '0') * 100) })} />
            </label>
            <label className="mt-3 flex items-center gap-2">
              <input type="checkbox" checked={Array.isArray(draft.multibuy_print_media) && draft.multibuy_print_media.length > 0}
                disabled={saving === 'multibuy_print_media'}
                onChange={e => save('multibuy_print_media', e.target.checked ? DEFAULT_MULTIBUY_PRINT_MEDIA : [])} />
              <span className="font-medium">Online prints count too</span>
            </label>
            <Button className="mt-2" disabled={saving === 'multibuy_pct'} onClick={async () => {
              const v = draft.multibuy_pct || {};
              const next = { '2': Number(v['2']) || 0, '3': Number(v['3']) || 0 };
              // Save the limit first, then the percentages (which reload the page's figures)
              const cap = Math.max(0, Math.round(Number(draft.multibuy_cap_pence) || 0));
              // If the limit does not save, stop: the error stays on screen and the percentages are not saved
              if (cap !== (settings?.multibuy_cap_pence?.value ?? 0) && !(await save('multibuy_cap_pence', cap))) return;
              await save('multibuy_pct', next['2'] === 0 && next['3'] === 0 ? {} : next);
            }}>Save multi-buy saving</Button>
          </div>
          <div className="flex items-end gap-3">
            <label className="flex-1">
              <span className="font-medium">Discount for paying online at the stall (%)</span>
              <p className="text-xs text-gray-500">Optional nudge away from cash/card reader. 0 = no discount.</p>
              <Input type="number" min={0} max={100} value={draft.stall_online_discount_pct ?? 0} onChange={e => setDraft({ ...draft, stall_online_discount_pct: Number(e.target.value || 0) })} />
            </label>
            <Button disabled={saving === 'stall_online_discount_pct'} onClick={() => save('stall_online_discount_pct', draft.stall_online_discount_pct)}>Save</Button>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={!!draft.welcome_gift_enabled}
              onChange={e => { setDraft({ ...draft, welcome_gift_enabled: e.target.checked }); save('welcome_gift_enabled', e.target.checked); }} />
            <span>
              <span className="font-medium">Free digital download with every print bought on the website</span> — online and at the stall.
              Account holders get it straight away; guests unlock it from the “account ready” email, which confirms their email address.
              Card-reader and cash sales don’t qualify, which is the nudge to pay on the website.
            </span>
          </label>
        </CardContent>
      </Card>
    </div>
  );
}
