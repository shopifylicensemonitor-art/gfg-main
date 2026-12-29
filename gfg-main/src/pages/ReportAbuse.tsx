import { Link } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { ReadingPage } from '@/components/public/ReadingPage';
import { Button } from '@/components/ui/button';
import { SUPPORT_EMAIL, supportLink } from '@/lib/support';

const DESCRIPTION = 'Got an email you didn’t want from someone using Peak Xender? How to stop it, and how to report the sender.';

const SECTIONS = [
  {
    id: 'stop',
    title: 'Stop the emails',
    body: (
      <>
        <p>Use the Unsubscribe button most mail apps show, or the unsubscribe link in the email if it has one. That sender’s campaigns then leave you out.</p>
        <p>You can also reply and ask them to stop.</p>
      </>
    ),
  },
  {
    id: 'report',
    title: 'Report the sender',
    body: (
      <>
        <p>If it’s spam, a scam, or they keep writing after you unsubscribed, forward the email to us at <a href={supportLink('Report abuse')}>{SUPPORT_EMAIL}</a>. It helps to include:</p>
        <ul>
          <li>the address it came from and the address that got it</li>
          <li>the day it arrived</li>
          <li>the full email with its headers, if you can. In Gmail on a computer: open it, press the three dots, then “Show original”.</li>
        </ul>
        <Button asChild className="mt-2 !text-primary-foreground hover:!no-underline"><a href={supportLink('Report abuse')}>Write a report</a></Button>
        <p>Don’t send us passwords or bank details, even if the email asked for them.</p>
      </>
    ),
  },
  {
    id: 'what-we-do',
    title: 'What we do with it',
    body: (
      <p>
        We compare it with our <Link to="/terms#spam">rules on spam</Link>. We can suspend an account that breaks them, and then its campaigns stop sending. We don’t pass your
        report on to the sender unless you ask us to.
      </p>
    ),
  },
  {
    id: 'your-data',
    title: 'See or delete what’s kept about you',
    body: <p>The <Link to="/privacy#recipients">Privacy Policy</Link> says what a sender’s account can hold about you and how to have it deleted.</p>,
  },
];

export default function ReportAbuse() {
  return (
    <>
      <SEO title="Report abuse" description={DESCRIPTION} schema={{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Report abuse - Peak Xender', description: DESCRIPTION }} />
      <ReadingPage title="Report abuse" intro="Got an email you didn’t want from someone using Peak Xender? Here is how to stop it and tell us." sections={SECTIONS} />
    </>
  );
}
