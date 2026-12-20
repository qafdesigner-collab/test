'use client';
import { AcademyHome } from '@/components/academy/learn';
import { TrainingCourses } from '@/components/training';

/** One place for all teacher training: professional development courses and the short platform courses. */
export default function Page() {
  return <AcademyHome base="/teacher/training/academy" portfolio="/teacher/training/portfolio" platform={<TrainingCourses base="/teacher/training" />} />;
}
