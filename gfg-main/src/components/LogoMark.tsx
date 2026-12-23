import { cn } from '@/lib/utils';

/** The mountain logo in small files made for this size (the full pictures weigh up to 900 KB). */
export function LogoMark({ alt = '', className }: { alt?: string; className?: string }) {
  return (
    <span className={cn('block h-9 w-9 shrink-0 overflow-hidden rounded-lg', className)}>
      <img src="/logo-mark-light.webp" alt={alt} width={128} height={128} className="h-full w-full dark:hidden" />
      <img src="/logo-mark-dark.webp" alt={alt} width={128} height={128} className="hidden h-full w-full dark:block" />
    </span>
  );
}
