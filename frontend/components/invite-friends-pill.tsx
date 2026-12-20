'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Gift, Users, X } from 'lucide-react';

const DISMISS_KEY = 'mg_invite_pill_dismissed';

export default function InviteFriendsPill() {
  const pathname = usePathname();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === '1') setDismissed(true);
    } catch {
      // sessionStorage may be unavailable in restricted contexts
    }
  }, []);

  if (dismissed || pathname === '/invite' || pathname.startsWith('/studio') || pathname === '/tools' || pathname === '/voice') {
    return null;
  }

  return (
    <div className="fixed bottom-5 right-5 z-40 hidden items-center rounded-2xl border border-[#cab3f3]/30 bg-[#171321]/92 text-white shadow-[0_16px_50px_rgba(0,0,0,.4)] backdrop-blur-xl transition hover:-translate-y-0.5 hover:border-[#cab3f3]/60 lg:flex">
      <Link href="/invite" className="flex items-center gap-3 py-2.5 pl-3.5 pr-2">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#b99aef]/15 text-[#d8c4fb]"><Gift size={16} /></span>
        <span className="grid leading-tight">
          <b className="text-sm">Give $5, get $5</b>
          <small className="mt-0.5 flex items-center gap-1 text-[11px] text-white/60"><Users size={11} /> Invite a creator</small>
        </span>
      </Link>
      <button
        type="button"
        aria-label="Dismiss referral banner"
        onClick={() => {
          setDismissed(true);
          try {
            sessionStorage.setItem(DISMISS_KEY, '1');
          } catch {
            // ignore
          }
        }}
        className="mr-1.5 inline-flex h-8 w-8 items-center justify-center rounded-xl text-white/50 transition hover:bg-white/10 hover:text-white"
      >
        <X size={14} />
      </button>
    </div>
  );
}
