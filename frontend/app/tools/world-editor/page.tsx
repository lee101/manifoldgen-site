import { createElement } from 'react';
import Script from 'next/script';
import Link from 'next/link';

export const metadata = {
  title: 'World Editor - terrain painting and Three.js export',
  description: 'Build castles and walled cities, sculpt mountains and paint waterfalls. Export textured PBR meshes or an editable Three.js project.',
  alternates: { canonical: '/tools/world-editor' },
};

export default function Page() {
  return (
    <main>
      <h1 className="sr-only">World Editor</h1>
      {createElement('world-editor')}
      <Script src="/world-editor/editor.js?v=11" />
      <div className="p-4 text-sm"><Link href="/tools">All tools</Link> · Local WebGL editor. Save world.json before leaving.</div>
    </main>
  );
}
