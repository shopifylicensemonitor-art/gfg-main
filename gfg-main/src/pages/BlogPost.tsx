import { Link, Navigate, useParams } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { Facts, ReadingPage } from '@/components/public/ReadingPage';
import { ARTICLE } from '@/lib/article';

const outside = { target: '_blank', rel: 'noopener noreferrer' };

const SECTIONS = [
  {
    id: 'who',
    title: 'Write to the right people',
    body: (
      <>
        <p>This matters more than any setting. Mail services watch what people do with your emails: open them, answer them, delete them or report them.</p>
        <ul>
          <li>Write to people who asked to hear from you, know you, or have a clear reason to care.</li>
          <li>Don’t buy lists. They hold old addresses, and people who never heard of you.</li>
          <li>Check a list before you use it. Emails to addresses that don’t exist come back, and that counts against you.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'prove',
    title: 'Prove the email is yours',
    body: (
      <>
        <p>If you send from your own domain, three records at your domain provider show that you’re allowed to. For a Gmail address, Google has done this already.</p>
        <Facts
          items={[
            { name: 'SPF', text: 'Lists the servers that may send for your domain. A domain has only one SPF record.' },
            { name: 'DKIM', text: 'Signs each email, so the receiver can see that it’s from you and wasn’t changed on the way.' },
            { name: 'DMARC', text: <>Says what to do with email that fails both checks. Start with <code>p=none</code>, which only reports, and get stricter once all is well.</> },
          ]}
        />
        <p><a href="https://support.google.com/mail/answer/81126" {...outside}>Google’s rules for senders</a> say what Gmail expects.</p>
      </>
    ),
  },
  {
    id: 'slowly',
    title: 'Start slowly',
    body: (
      <>
        <p>A new mailbox that suddenly sends hundreds of emails looks like a stolen one. Start with a few a day and add more over some weeks.</p>
        <p>Peak Xender does this for a new mailbox by itself. It also leaves a random gap between emails and stops at the daily limit you set.</p>
      </>
    ),
  },
  {
    id: 'write',
    title: 'Write like a person',
    body: (
      <ul>
        <li>Say who you are and why you’re writing to them in particular.</li>
        <li>Use a subject that says what’s inside. Never one that tricks people into opening it.</li>
        <li>Keep it short, with one question and few links.</li>
        <li>Read it once as if a stranger had sent it to you.</li>
      </ul>
    ),
  },
  {
    id: 'stop',
    title: 'Make it easy to stop',
    body: (
      <p>
        Someone who can’t find the way out presses “Report spam” instead, and that hurts far more. Campaign emails sent with Peak Xender carry the unsubscribe
        details mail apps use for their own button, and people who unsubscribe are left out from then on.
      </p>
    ),
  },
  {
    id: 'no-promise',
    title: 'What nobody can promise',
    body: (
      <p>
        No tool can guarantee the inbox, ours included. The receiver’s mail service decides. If your emails start landing in spam, stop, find out why, and go on with fewer
        and better ones. <Link to="/help">Help</Link> shows where the settings are.
      </p>
    ),
  },
];

export default function BlogPost() {
  const { slug } = useParams<{ slug: string }>();
  if (slug !== ARTICLE.slug) return <Navigate to="/blog" replace />;
  return (
    <>
      <SEO title={ARTICLE.title} description={ARTICLE.summary} ogType="article" schema={{ '@context': 'https://schema.org', '@type': 'Article', headline: ARTICLE.title, description: ARTICLE.summary, dateModified: '2026-12-28', author: { '@type': 'Organization', name: 'Peak Xender' } }} />
      <ReadingPage title={ARTICLE.title} intro={ARTICLE.summary} updated="28 December 2026" sections={SECTIONS} />
    </>
  );
}
