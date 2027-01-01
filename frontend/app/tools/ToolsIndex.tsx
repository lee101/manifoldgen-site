'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Search, UserRound, X } from 'lucide-react';
import styles from './page.module.css';

import type { ToolCard } from '@/lib/tools-catalog';

function ToolPreview({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    const update = () => {
      if (!visible || document.hidden) {
        video.pause();
        return;
      }
      if (!video.hasAttribute('src')) video.src = src;
      if (motion.matches) video.pause();
      else void video.play().catch(() => {});
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(video);
    motion.addEventListener('change', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      observer.disconnect();
      motion.removeEventListener('change', update);
      document.removeEventListener('visibilitychange', update);
      video.pause();
    };
  }, [src]);
  return <video ref={ref} muted loop playsInline preload="metadata" aria-hidden="true" />;
}

const normalize = (text: string) => text.toLowerCase().replace(/[-_\s]+/g, ' ').trim();

export default function ToolsIndex({ tools }: { tools: readonly ToolCard[] }) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches && document.activeElement === document.body) {
      search.current?.focus({ preventScroll: true });
    }
  }, []);
  const filtered = useMemo(() => {
    const q = normalize(query);
    if (!q) return tools;
    const words = q.split(' ');
    return tools.filter((tool) => {
      const text = normalize([tool.name, tool.label, tool.copy, tool.meta].join(' '));
      return words.every(word => text.includes(word));
    });
  }, [tools, query]);

  return <>
    <header className={styles.bar}>
      <Link href="/" className={styles.brand}>ManifoldGen</Link>
      <div className={styles.search} role="search">
        <Search size={15} />
        <input
          type="search"
          ref={search}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setQuery('');
          }}
          placeholder="Search tools"
          aria-label="Search tools"
          data-testid="tools-search"
        />
        {query && <button className={styles.clear} type="button" aria-label="Clear search"
          onClick={() => { setQuery(''); search.current?.focus(); }}><X size={16} /></button>}
        <span className={styles.count} role="status">{filtered.length}<span className={styles.srOnly}> tools</span></span>
      </div>
      <Link href="/account" className={styles.account} aria-label="Account"><UserRound size={19} /></Link>
    </header>
    <h1 className={styles.srOnly}>AI creative tools</h1>
    <section className={styles.grid}>
      {filtered.map((tool) => <Link key={tool.href} href={tool.href} prefetch={false} className={`${styles.card} ${tool.layout ? styles[tool.layout] : ''}`}>
        {tool.kind === 'video' && !/\.(jpe?g|png|webp)$/i.test(tool.src)
          ? <ToolPreview src={tool.src} />
          : <img src={tool.src} alt={tool.assetLabel || `${tool.name} real output`} loading="lazy"
            ref={(element) => { if (element?.complete && element.naturalWidth === 0) element.style.visibility = 'hidden'; }}
            onError={(event) => { event.currentTarget.style.visibility = 'hidden'; }} />}
        <span className={styles.tag}>{tool.label}</span>
        <div className={styles.copy}>
          <h2>{tool.name}</h2>
          <p>{tool.copy}</p>
          <small>{tool.meta}</small>
        </div>
      </Link>)}
      {filtered.length === 0 ? <p className={styles.empty} data-testid="tools-empty">No tool matches “{query}”.</p> : null}
    </section>
  </>;
}
