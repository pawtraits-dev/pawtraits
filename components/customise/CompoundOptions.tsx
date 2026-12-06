'use client';

/** Compound designs: the customer's words (a name per pet, and picks from lists). Brief 05b. */
import type { CustomerVariable } from '@/lib/compound/values';
import { nameError } from './compound-form';

export default function CompoundOptions({ variables, values, onChange, disabled = false }: {
  variables: CustomerVariable[];
  values: Record<string, string>;
  onChange: (v: Record<string, string>) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-3">
      {variables.map(v => {
        const id = `compound-${v.key}`;
        const set = (val: string) => onChange({ ...values, [v.key]: val });
        if (v.kind === 'name') {
          const err = nameError(v, values[v.key] ?? '');
          return (
            <div key={v.key}>
              <label htmlFor={id} className="block text-sm font-medium text-gray-800">{v.label}</label>
              <input id={id} value={values[v.key] ?? ''} onChange={e => set(e.target.value.slice(0, v.maxLength ?? 16))}
                maxLength={v.maxLength} autoComplete="off" autoCapitalize="words" disabled={disabled}
                className="mt-1 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-lg font-semibold placeholder:font-normal placeholder:text-gray-400 disabled:bg-gray-100 disabled:text-gray-500" />
              <p className="mt-1 text-xs text-gray-500">Letters only, up to {v.maxLength}.</p>
              {err && <p role="alert" className="mt-1 text-sm text-red-700">{err}</p>}
            </div>
          );
        }
        return (
          <div key={v.key}>
            <label htmlFor={id} className="block text-sm font-medium text-gray-800">{v.label}</label>
            <select id={id} value={values[v.key] ?? ''} onChange={e => set(e.target.value)} disabled={disabled}
              className="mt-1 block h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-base font-semibold disabled:bg-gray-100 disabled:text-gray-500">
              {(v.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
        );
      })}
    </div>
  );
}
