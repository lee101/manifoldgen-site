import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Terms covering ManifoldGen accounts, prepaid credits, subscriptions, generated media rights, acceptable use, and refunds.',
  alternates: { canonical: '/terms' },
  openGraph: {
    title: 'Terms of Service | ManifoldGen',
    description: 'Terms covering ManifoldGen accounts, prepaid credits, subscriptions, generated media rights, and refunds.',
    url: '/terms',
    images: [{ url: '/brand/manifoldgen-og.webp', width: 1200, height: 630, alt: 'ManifoldGen Terms of Service' }],
  },
};

const sections = [
  {
    heading: 'Accounts and access',
    body: [
      'You may sign in with a supported wallet address or email and password. Keep your API keys and login credentials private; activity performed with your API key is billed to your account.',
      'You must be legally able to enter into these terms and comply with the laws applicable to you when using ManifoldGen.',
    ],
  },
  {
    heading: 'Credits, billing, and refunds',
    body: [
      'Generation runs on prepaid credits ($0.01 per credit) or an active subscription plan. Estimated costs are shown before jobs are submitted where metered pricing applies.',
      'When a generation job fails on our servers or an upstream provider returns an error without delivering output, the held or charged credits for that failed job are refunded to your balance automatically.',
      'Card payments are processed by Stripe under Stripe’s terms. Cryptocurrency deposits are credited once confirmed on-chain.',
      'Completed generations and successfully delivered media are non-refundable except where required by law.',
    ],
  },
  {
    heading: 'Your prompts and generated media',
    body: [
      'As between you and ManifoldGen, you retain responsibility for the prompts, reference images, audio, and videos you submit, and you may use outputs you generate commercially unless an upstream model specifies otherwise.',
      'Do not upload reference media, voices, likenesses, or copyrighted assets you do not have the right to use.',
      'Public gallery inclusion follows our privacy policy: non-NSFW public generations may appear in gallery discovery, while NSFW-classified outputs stay private to your account.',
    ],
  },
  {
    heading: 'Acceptable use',
    body: [
      'Do not use ManifoldGen to generate illegal content, violate others’ legal rights, engage in fraud or harassment, attempt to abuse billing or rate limits, or interfere with platform infrastructure.',
      'Content involving minors in sexual or abusive contexts is strictly prohibited and may result in immediate account termination and reporting as required by law.',
    ],
  },
  {
    heading: 'Availability and third-party models',
    body: [
      'ManifoldGen routes requests across both hosted infrastructure and third-party model providers. Model availability, speed, and pricing can change as providers update their services.',
      'The service is provided “as is” without warranties of uninterrupted availability. To the fullest extent permitted by law, ManifoldGen is not liable for indirect or consequential damages arising from use of the service.',
    ],
  },
  {
    heading: 'Changes and contact',
    body: [
      'We may update these terms as features evolve. Material updates will be reflected by the effective date on this page.',
      'Questions about billing, accounts, or these terms can be sent using the email associated with your account or via the contact details published on manifoldgen.com.',
    ],
  },
];

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[var(--color-ink)] text-white">
      <div className="mx-auto max-w-3xl px-5 py-12">
        <Link href="/" className="inline-flex min-h-[40px] items-center text-sm text-white/65 transition hover:text-white">
          ← Back to ManifoldGen
        </Link>
        <h1 className="mt-4 text-4xl font-bold tracking-tight">Terms of Service</h1>
        <p className="mt-2 text-sm text-white/55">Effective December 20, 2026 · manifoldgen.com</p>
        <div className="mt-10 space-y-10">
          {sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-xl font-semibold">{section.heading}</h2>
              <ul className="mt-4 space-y-3">
                {section.body.map((line) => (
                  <li key={line} className="flex gap-3 text-[15px] leading-7 text-white/75">
                    <span className="mt-[11px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--color-accent-solid)]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
