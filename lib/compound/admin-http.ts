/** Compound designs: small helpers shared by the admin API routes (server only). */
import { NextResponse } from 'next/server';
import { getAdminIdentity } from '@/lib/qr/server';
import { COMPOUND_MIGRATION } from './server';
import type { Problem } from './types';

export const UUID = /^[0-9a-f-]{36}$/i;

export const unavailable = () => NextResponse.json({ unavailable: true, migration: COMPOUND_MIGRATION });
export const fail = (error: string, status = 400, extra?: { errors?: string[]; problems?: Problem[] }) => NextResponse.json({ error, ...extra }, { status });

/** First name of the signed-in admin, else their id, else 'admin'. Call only after requireAdmin(). */
export async function adminBy(): Promise<string> {
  const who = await getAdminIdentity();
  return who?.firstName || who?.id || 'admin';
}

export async function readJson(request: Request): Promise<Record<string, any>> {
  const b = await request.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}
