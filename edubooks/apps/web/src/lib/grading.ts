'use client';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { GRADE_BANDS, type Bands } from '@/lib/print-docs';

export interface Band { min: number; grade: string; label: string; points?: number | null }
export interface Scale { id: string | null; name: string; bands: Band[]; passPercent: number }

export const toBands = (b: Band[]): Bands => b.map((x) => [x.min, x.grade, x.label ?? '']);

/** The school's grading system (staff only), as bands for report cards and result sheets. Falls back to the standard one. */
export function useGradeBands(): Bands {
  const q = useQuery({ queryKey: ['gradeDefault'], queryFn: () => api.get<Scale>('/grading/default'), staleTime: 5 * 60_000 });
  return q.data?.bands?.length ? toBands(q.data.bands) : GRADE_BANDS;
}
