import { Link } from 'react-router-dom';
import type { InboxMessage } from '@/api';
import { KindPill } from '@/components/inbox/KindPill';
import { senderName } from '@/components/inbox/kinds';
import { ListGroup } from '@/components/ui/list-row';
import { timeAgo } from '@/lib/time';
import { cn } from '@/lib/utils';

interface ReplyListProps {
  messages: InboxMessage[];
  openId: number | null;
  /** The filters, so they're still there when you come back. */
  search: string;
  onOpen: () => void;
}

/** Your replies, newest first. A dot and bold text mean you haven't read it. */
export function ReplyList({ messages, openId, search, onOpen }: ReplyListProps) {
  return (
    <ListGroup>
      {messages.map((m) => {
        const unread = !m.is_read;
        return (
          <Link
            key={m.id}
            to={`/inbox/${m.id}${search}`}
            onClick={onOpen}
            aria-current={m.id === openId ? 'true' : undefined}
            className={cn('relative block py-3 pl-7 pr-4 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring', m.id === openId && 'lg:bg-primary/10 lg:hover:bg-primary/10')}
          >
            {unread && <span className="absolute left-3 top-[1.15rem] h-2 w-2 rounded-full bg-primary"><span className="sr-only">Unread</span></span>}
            <span className="flex items-baseline gap-3">
              <span className={cn('min-w-0 flex-1 truncate text-base text-foreground lg:text-sm', unread ? 'font-semibold' : 'font-medium')}>{senderName(m)}</span>
              <time dateTime={m.created_at} className="shrink-0 text-xs text-muted-foreground">{timeAgo(m.created_at)}</time>
            </span>
            <span className={cn('block truncate text-sm', unread ? 'text-foreground' : 'text-muted-foreground')}>{m.subject || 'No subject'}</span>
            <span className="mt-0.5 block truncate text-sm text-muted-foreground">{m.snippet || 'No text'}</span>
            {(m.sentiment !== 'neutral' || m.replied_at) && (
              <span className="mt-1.5 flex flex-wrap items-center gap-2">
                <KindPill kind={m.sentiment} />
                {m.replied_at && <span className="text-xs text-muted-foreground">You answered</span>}
              </span>
            )}
          </Link>
        );
      })}
    </ListGroup>
  );
}
