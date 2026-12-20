import type { Metadata } from 'next';
import RenderClient from './render-client';

export const metadata: Metadata = {
  title: 'Studio Render',
  robots: { index: false, follow: false },
  alternates: { canonical: '/studio/render' },
};

export default function Page() {
  return <RenderClient />;
}
