import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Account & Billing',
  description: 'Manage your ManifoldGen sign-in, credit balance, subscription, invoices, and API keys.',
  alternates: { canonical: '/account' },
  openGraph: {
    title: 'Account & Billing | ManifoldGen',
    description: 'Manage your ManifoldGen balance, subscription, invoices, and API keys.',
    url: '/account',
    images: [{ url: '/brand/manifoldgen-og.webp', width: 1200, height: 630, alt: 'ManifoldGen account and billing' }],
  },
};

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
