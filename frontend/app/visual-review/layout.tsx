import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Visual Review',
  robots: { index: false, follow: false },
};

export default function VisualReviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
