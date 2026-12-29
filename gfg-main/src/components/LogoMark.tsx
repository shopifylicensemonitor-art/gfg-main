import { cn } from '@/lib/utils';

/** The mountain, the X and the arrow, in one colour: navy on light, white on dark. */
export function LogoMark({ alt = '', className }: { alt?: string; className?: string }) {
  return (
    <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center text-link dark:text-foreground', className)}>
      <svg viewBox="24 90 464 316" fill="currentColor" className="w-full" {...(alt ? { role: 'img', 'aria-label': alt } : { 'aria-hidden': true })}>
        <path d="M33 390 171 187 189 213 256 110 303 183 293 199 263 152 258 222 246 184 231 182 195 230 181 230 171 214 66 373H190L232 300 188 240H232L256 272 322 181 310 165 377 134 368 208 354 198 278 300 327 373H446L370 262 361 280 368 313 330 250 343 237 358 253 370 236 479 390H295L257 330 218 390Z" />
        <path d="M180 243 188 258 176 290 154 312 155 290Z" />
      </svg>
    </span>
  );
}
