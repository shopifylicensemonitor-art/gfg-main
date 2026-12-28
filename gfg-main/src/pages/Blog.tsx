import { SEO } from '@/components/SEO';
import { BackToDashboard, PageFrame } from '@/components/public/PageFrame';
import { ListGroup } from '@/components/ui/list-row';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { ARTICLE } from '@/lib/article';

const READS = [
  { to: `/blog/${ARTICLE.slug}`, title: ARTICLE.title, detail: ARTICLE.summary },
  { to: '/help', title: 'How Peak Xender works', detail: 'Mailboxes, contacts, campaigns and replies, step by step.' },
];

export default function Blog() {
  return (
    <PageFrame>
      <SEO title="Blog" description="Plain advice on sending email people want to read, and how to use Peak Xender." />
      <div className="mx-auto max-w-2xl space-y-6">
        <BackToDashboard />
        <div className="space-y-2">
          <h1 className="text-display font-bold">Blog</h1>
          <p className="text-base text-muted-foreground">Plain advice on sending email people want to read.</p>
        </div>
        <ListGroup>
          {READS.map(({ to, title, detail }) => (
            <Link key={to} to={to} className="flex min-h-[60px] items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <span className="min-w-0 flex-1">
                <span className="block text-base font-medium text-foreground">{title}</span>
                <span className="block text-sm text-muted-foreground">{detail}</span>
              </span>
              <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </ListGroup>
      </div>
    </PageFrame>
  );
}
