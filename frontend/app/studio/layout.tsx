import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Creative Video & Image Studio',
  description:
    'Edit timelines, generate AI video, images, voice, and music, apply tracked motion FX, and export MP4 right in your browser.',
  alternates: { canonical: '/studio' },
  openGraph: {
    title: 'Creative Video & Image Studio | ManifoldGen',
    description: 'Browser-based timeline editor with AI video, image, voice, music, and tracked FX tools.',
    url: '/studio',
    images: [{ url: '/brand/manifoldgen-og.webp', width: 1200, height: 630, alt: 'ManifoldGen Studio' }],
  },
};

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return children;
}
