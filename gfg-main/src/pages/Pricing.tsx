import { Link } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { ReadingPage } from '@/components/public/ReadingPage';
import { Button } from '@/components/ui/button';
import { supportLink } from '@/lib/support';

const DESCRIPTION = 'Peak Xender is free for now and needs no card. See the free plan and the one paid plan we have in mind for later.';

/** Now is what lib/limits.js gives every account. The other two are plans: nothing charges or enforces them yet. */
const ROWS = [
  { name: 'Price', now: 'Free', free: '$0', pro: '$15 a month' },
  { name: 'Mailboxes', now: '10', free: '1', pro: '10' },
  { name: 'Emails a day', now: '2,000', free: '50', pro: '2,000' },
  { name: 'Contacts', now: '50,000', free: '500', pro: '50,000' },
  { name: 'Follow-ups', now: 'Yes', free: 'Yes', pro: 'Yes' },
  { name: 'Replies in one inbox', now: 'Yes', free: 'Yes', pro: 'Yes' },
];

const cell = 'px-2 py-3 text-right align-top tabular-nums sm:px-4';

const SECTIONS = [
  {
    id: 'plans',
    title: 'Now and later',
    body: (
      <>
        <p>While we finish the app, everyone gets everything for free. Later there will be a free plan and a paid one. These are the prices we have in mind, and they can still change.</p>
        <table className="w-full table-fixed border-y border-border text-left text-base">
          <thead>
            <tr className="border-b border-border">
              <td className="w-[34%] py-3" />
              <th scope="col" className={`${cell} font-semibold`}>Now</th>
              <th scope="col" className={`${cell} font-semibold`}>Free <span className="block text-sm font-normal text-muted-foreground">later</span></th>
              <th scope="col" className={`${cell} pr-0 font-semibold sm:pr-0`}>Pro <span className="block text-sm font-normal text-muted-foreground">later</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {ROWS.map((r) => (
              <tr key={r.name}>
                <th scope="row" className="py-3 pr-2 align-top font-medium">{r.name}</th>
                <td className={cell}>{r.now}</td>
                <td className={cell}>{r.free}</td>
                <td className={`${cell} pr-0 sm:pr-0`}>{r.pro}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-muted-foreground">
          Your email provider has its own daily limit, often lower than ours: about 500 for free Gmail. A new mailbox starts at 20 emails a day here and grows over three weeks.
        </p>
      </>
    ),
  },
  {
    id: 'before-it-costs',
    title: 'Before anything costs money',
    body: (
      <ul>
        <li>We’ll email you at least 30 days ahead, with the final prices.</li>
        <li>Nothing is charged by itself. We don’t have your card, so you’d have to choose the paid plan first.</li>
        <li>If you don’t, you move to the free plan. Your contacts, emails and replies stay, and you can still download them.</li>
      </ul>
    ),
  },
  {
    id: 'other-costs',
    title: 'What else you may pay for',
    body: (
      <p>
        Peak Xender doesn’t include a mailbox. You bring your own, and your provider may charge for it. The AI buttons work with your own AI key, and that service bills you directly.
        Anything unclear? <a href={supportLink()}>Write to us</a>.
      </p>
    ),
  },
];

export default function Pricing() {
  const signedIn = Boolean(localStorage.getItem('auth_token'));
  return (
    <>
      <SEO
        title="Pricing"
        description={DESCRIPTION}
        keywords={['Peak Xender pricing', 'free email campaigns']}
        schema={{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Pricing - Peak Xender', description: DESCRIPTION }}
      />
      <ReadingPage
        title="Free for now"
        intro={(
          <>
            You don’t need a card to start.
            <Button asChild variant="cta" size="lg" className="mt-6 flex w-full text-base sm:w-fit">
              <Link to={signedIn ? '/dashboard' : '/login'}>{signedIn ? 'Open your dashboard' : 'Get started'}</Link>
            </Button>
          </>
        )}
        sections={SECTIONS}
      />
    </>
  );
}
