'use client';

import { useState } from 'react';

export function CopyMarkdownButton({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" onClick={async () => { await navigator.clipboard.writeText(markdown); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="inline-flex min-h-[40px] items-center rounded-full border border-white/15 px-4 py-2 text-xs font-medium text-white/80 hover:border-white/35 hover:text-white">{copied ? 'Copied' : 'Copy Markdown for LLMs'}</button>;
}
