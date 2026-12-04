'use client';

/** Compound designs admin: one input per name variable, one select per choice variable. */
import { customerVariables } from '@/lib/compound/values';
import type { ChoiceList, TemplateDefinition } from '@/lib/compound/types';

interface Props {
  definition: TemplateDefinition;
  lists: ChoiceList[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}

export default function ValuesForm({ definition, lists, values, onChange }: Props) {
  const vars = Array.isArray(definition?.variables) && Array.isArray(definition?.slots) ? customerVariables(definition, lists) : [];
  const listKey = (key: string) => {
    const v = definition.variables.find(x => x.key === key);
    return v && v.kind === 'choice' ? v.list : '';
  };
  const set = (k: string, v: string) => onChange({ ...values, [k]: v });
  if (vars.length === 0) return <p className="text-xs text-gray-500">This template has no words to fill in.</p>;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {vars.map(v => (
        <label key={v.key} className="block text-xs text-gray-700">{v.label}
          {v.kind === 'name' ? (
            <input value={values[v.key] ?? ''} maxLength={v.maxLength} onChange={e => set(v.key, e.target.value)}
              className="mt-0.5 w-full rounded border border-gray-300 px-2 py-1 text-sm text-gray-900" />
          ) : (v.options ?? []).length === 0 ? (
            <span className="mt-0.5 block text-sm text-red-700">{`List "${listKey(v.key)}" not found`}</span>
          ) : (
            <select value={values[v.key] ?? v.default ?? ''} onChange={e => set(v.key, e.target.value)}
              className="mt-0.5 w-full rounded border border-gray-300 bg-white px-2 py-1 text-sm text-gray-900">
              {(v.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
        </label>
      ))}
    </div>
  );
}
