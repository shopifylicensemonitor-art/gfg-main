import { Link } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { ReadingPage } from '@/components/public/ReadingPage';

const DESCRIPTION = 'Peak Xender sends personal email campaigns from your own mailbox, follows up, and brings the replies into one inbox.';

const SECTIONS = [
  {
    id: 'what-it-does',
    title: 'What it does',
    body: (
      <p>
        You connect the Gmail or SMTP mailboxes you already use, import your contacts, and write one email with a few follow-ups. Peak Xender sends it to each person
        separately, with their own details filled in. It follows up with the people who stay quiet and leaves out the ones who reply or unsubscribe.
      </p>
    ),
  },
  {
    id: 'how-it-started',
    title: 'How it started',
    body: (
      <p>
        Peak Xender began as a small tool in the browser: paste a list, write one email, and send it from your own mail app. That is still here for one-off emails. It’s
        called Quick Send.
      </p>
    ),
  },
  {
    id: 'your-data',
    title: 'Where your data is',
    body: (
      <p>
        Your contacts, campaigns and mailboxes are kept in your account on our server, so a campaign carries on while your computer is off. Other customers can’t see
        them. The <Link to="/privacy">Privacy Policy</Link> says what we keep, who else handles it, and how to delete it.
      </p>
    ),
  },
  {
    id: 'contact',
    title: 'Get in touch',
    body: <p>Questions or ideas? The <Link to="/contact">Contact page</Link> shows how to reach us.</p>,
  },
];

export default function About() {
  return (
    <>
      <SEO
        title="About Peak Xender"
        description={DESCRIPTION}
        keywords={['about Peak Xender', 'email outreach', 'cold email from Gmail']}
        schema={{ '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About Peak Xender', description: DESCRIPTION }}
      />
      <ReadingPage
        title="About Peak Xender"
        intro="Email outreach from your own mailbox, one personal email at a time."
        sections={SECTIONS}
      />
    </>
  );
}
