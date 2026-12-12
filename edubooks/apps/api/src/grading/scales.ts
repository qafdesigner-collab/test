import { BadRequestException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../db/db.service';

/** One grade: from `min`% up to the next band. `points` is optional (e.g. GPA 4.0). */
export interface Band { min: number; grade: string; label: string; points?: number | null }
export interface Scale { id: string | null; name: string; bands: Band[]; passPercent: number }

/** The grading used when a school has not made its own (same as the printed report cards always had). */
export const BUILTIN: Scale = {
  id: null, name: 'Knowledge Gate standard (A* – E)', passPercent: 40,
  bands: [
    { min: 90, grade: 'A*', label: 'Outstanding' }, { min: 80, grade: 'A', label: 'Excellent' }, { min: 70, grade: 'B', label: 'Very good' },
    { min: 60, grade: 'C', label: 'Good' }, { min: 50, grade: 'D', label: 'Satisfactory' }, { min: 0, grade: 'E', label: 'Needs support' },
  ],
};

/** Checks and tidies bands: highest first, a band that starts at 0, no two with the same start. */
export function cleanBands(bands: Band[]): Band[] {
  if (!Array.isArray(bands) || bands.length < 2 || bands.length > 20) throw new BadRequestException('A grading system needs 2 to 20 grades');
  const out = bands.map((b, i) => {
    const min = Number(b.min); const grade = String(b.grade ?? '').trim(); const label = String(b.label ?? '').trim().slice(0, 60);
    if (!Number.isFinite(min) || min < 0 || min > 100) throw new BadRequestException(`Grade ${i + 1}: the starting % must be between 0 and 100`);
    if (!grade || grade.length > 12) throw new BadRequestException(`Grade ${i + 1}: give a grade of 1 to 12 characters (e.g. A+, 1, Merit)`);
    const points = b.points === null || b.points === undefined || (b.points as unknown) === '' ? null : Number(b.points);
    if (points !== null && (!Number.isFinite(points) || points < 0 || points > 100)) throw new BadRequestException(`Grade ${grade}: points must be between 0 and 100`);
    return { min: Math.round(min * 10) / 10, grade, label, points };
  }).sort((a, b) => b.min - a.min);
  if (new Set(out.map((b) => b.min)).size !== out.length) throw new BadRequestException('Two grades start at the same %');
  if (out[out.length - 1].min !== 0) throw new BadRequestException('The lowest grade must start at 0%');
  return out;
}

/** The band a % falls in (bands highest first). */
export const bandOf = (bands: Band[], pct: number | null | undefined) => (pct === null || pct === undefined ? null : bands.find((b) => pct >= b.min) ?? bands[bands.length - 1]);

const toScale = (r: any): Scale => ({ id: r.id, name: r.name, bands: r.bands, passPercent: r.pass_percent });

/** The school's default grading system (or the built-in one). */
export async function defaultScale(db: DbService): Promise<Scale> {
  const r = (await db.q.execute(sql`SELECT id, name, bands, pass_percent FROM grading_scales WHERE is_default LIMIT 1`)).rows[0];
  return r ? toScale(r) : BUILTIN;
}

/** A chosen grading system, falling back to the school's default. Several at once are loaded with one query. */
export async function scalesById(db: DbService, ids: (string | null | undefined)[]) {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  const map = new Map<string | null, Scale>([[null, await defaultScale(db)]]);
  if (want.length) {
    const rows = (await db.q.execute(sql`SELECT id, name, bands, pass_percent FROM grading_scales WHERE id = ANY(${`{${want.join(',')}}`}::uuid[])`)).rows;
    for (const r of rows) map.set((r as any).id, toScale(r));
  }
  return (id: string | null | undefined) => map.get(id ?? null) ?? map.get(null)!;
}
