import { useState } from 'react';
import { cn } from '@/lib/utils';

/** Up to two letters for a name: "Ada Obi" gives AO. */
function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters.map((w) => [...w][0]).join('').toUpperCase() || '?';
}

/** A person's picture, or their initials when there is none or it can't be loaded. */
export function UserPhoto({ name, src, className }: { name: string; src?: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className={cn('flex h-8 w-8 shrink-0 overflow-hidden rounded-full text-[11px] font-bold ring-1 ring-border', className)}>
      {src && src !== failed ? (
        // Google refuses profile pictures to requests that say which site they come from.
        <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(src)} className="h-full w-full object-cover" />
      ) : (
        <span aria-hidden="true" className="flex h-full w-full items-center justify-center bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500 text-white">
          {initials(name)}
        </span>
      )}
    </span>
  );
}
