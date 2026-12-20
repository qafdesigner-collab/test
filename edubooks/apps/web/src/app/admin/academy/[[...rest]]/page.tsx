import { redirect } from 'next/navigation';

/** Teacher Academy is now part of Teacher Training: old links still work. */
export default async function Page({ params }: { params: Promise<{ rest?: string[] }> }) {
  const rest = (await params).rest ?? [];
  if (!rest.length) redirect('/admin/training');
  if (rest[0] === 'portfolio') redirect('/admin/training/portfolio');
  redirect(`/admin/training/academy/${rest.map(encodeURIComponent).join('/')}`);
}
