import React from 'react';
import { ShieldAlert, ShieldCheck, Lock } from 'lucide-react';

interface Props {
  zone: 'safe' | 'caution' | 'protected';
  compact?: boolean;
}

export const SafetyBadge: React.FC<Props> = ({ zone, compact = false }) => {
  if (zone === 'protected') {
    return (
      <span
        title="Protected system or program folder — strictly locked from moving or deleting"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-700/70 text-slate-300 border border-slate-600/60"
      >
        <Lock className="w-3 h-3 text-slate-400" />
        {!compact && 'Protected'}
      </span>
    );
  }
  if (zone === 'caution') {
    return (
      <span
        title="AppData or developer folder — review carefully before removing"
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30"
      >
        <ShieldAlert className="w-3 h-3" />
        {!compact && 'Caution'}
      </span>
    );
  }
  return (
    <span
      title="User space — safe to organize or send to Recycle Bin"
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
    >
      <ShieldCheck className="w-3 h-3" />
      {!compact && 'Safe'}
    </span>
  );
};
