import AnimaTool from '../../tool/anima/AnimaTool';

export const metadata = {
  title: 'Anima Anime Art Generator',
  robots: { index: false, follow: true },
  alternates: { canonical: '/tool/anima' },
};

export default function AnimaAliasPage() {
  return <AnimaTool />;
}
