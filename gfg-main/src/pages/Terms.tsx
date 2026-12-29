import { Link } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { ReadingPage } from '@/components/public/ReadingPage';
import { SUPPORT_EMAIL, supportLink } from '@/lib/support';

const DESCRIPTION = 'The rules for using Peak Xender: what the service does, your responsibilities when you email people, and our policy on spam.';

const SECTIONS = [
  {
    id: 'service',
    title: 'The service',
    body: (
      <>
        <p>
          Peak Xender is an email campaign platform. It sends the campaigns you set up from the Google or SMTP mailboxes you connect, personalises and schedules them,
          tracks them, and collects the replies.
        </p>
        <p>
          Connecting a Google account lets Peak Xender send the emails you set up and check your mailbox for replies to them. The{' '}
          <Link to="/privacy#google">Privacy Policy</Link> says exactly what it reads and keeps.
        </p>
      </>
    ),
  },
  {
    id: 'responsibilities',
    title: 'Your responsibilities',
    body: (
      <p>
        You represent that you have consent or valid legal grounds to email the contacts in your campaigns. You must follow all relevant laws and regulations governing
        electronic communications in your jurisdiction (such as CAN-SPAM in the US, GDPR in Europe, and CASL in Canada). Peak Xender is not liable for user
        non-compliance.
      </p>
    ),
  },
  {
    id: 'spam',
    title: 'No spam',
    body: (
      <p>
        You agree not to use Peak Xender to send unsolicited spam, deceptive subject lines, malware, or phishing campaigns. Accounts engaging in high bounce rates,
        abusive sending patterns, or illegal activity are subject to immediate suspension. Anyone can <Link to="/report-abuse">report abuse</Link>.
      </p>
    ),
  },
  {
    id: 'google',
    title: 'Your Google account',
    body: (
      <p>
        When you connect a Google account, you authorize us to keep the keys Google gives us and use them only to send the emails you set up and to find the replies to
        them. Peak Xender’s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">Google API Services User Data Policy</a>,
        including the Limited Use requirements.
      </p>
    ),
  },
  {
    id: 'disclaimer',
    title: 'Disclaimer and support',
    body: (
      <p>
        Peak Xender is provided “as is”. For support or questions about these terms, write to <a href={supportLink()}>{SUPPORT_EMAIL}</a>.
      </p>
    ),
  },
];

export default function Terms() {
  return (
    <>
      <SEO
        title="Terms of Service"
        description={DESCRIPTION}
        keywords={['Peak Xender terms', 'anti spam compliance', 'email outreach legal rules']}
        schema={{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Terms of Service - Peak Xender', description: DESCRIPTION }}
      />
      <ReadingPage
        title="Terms of Service"
        intro="The rules for using Peak Xender. By signing in you agree to them."
        updated="28 December 2026"
        sections={SECTIONS}
      />
    </>
  );
}
