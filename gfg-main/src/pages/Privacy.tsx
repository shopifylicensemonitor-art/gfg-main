import { Link } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { Facts, ReadingPage } from '@/components/public/ReadingPage';
import { SUPPORT_EMAIL, supportLink } from '@/lib/support';

const DESCRIPTION = 'What Peak Xender keeps about you, how it uses your mailboxes, who else handles your data, and how to delete it.';

const outside = { target: '_blank', rel: 'noopener noreferrer' };

/**
 * Every statement here describes what the app does. The ones the server has to
 * keep are checked by test/privacy-promises.test.js: change them together.
 */
const SECTIONS = [
  {
    id: 'in-short',
    title: 'In short',
    body: (
      <ul>
        <li>We use your contacts, emails and mailboxes only for the features you use, such as sending, following up and showing you the replies.</li>
        <li>From your inbox we keep only messages from your contacts and from people you’ve emailed here. We never keep the rest.</li>
        <li>Mailbox passwords, Google keys and AI keys are encrypted before they’re saved.</li>
        <li>We don’t sell your data, use it for advertising or train AI models with it.</li>
        <li>You can download your data or delete your account yourself, at any time.</li>
      </ul>
    ),
  },
  {
    id: 'what-we-keep',
    title: 'What we keep',
    body: (
      <Facts
        items={[
          { name: 'Your account', text: 'Your name, email address and profile picture from Google. For each device you sign in on: its browser, IP address and when you used it. A history of sign-ins and important changes.' },
          { name: 'Mailboxes', text: 'The address, your sending limits, the other addresses Gmail lets you send from, whether it still works, and what it takes to send from it: keys from Google, or your mail servers’ addresses, username and password. For a mailbox that isn’t Gmail, also how far we’ve read, so we don’t read the same messages twice.' },
          { name: 'Contacts', text: 'The addresses and columns you import, whether an address looks valid or an email to it came back, and who has unsubscribed.' },
          { name: 'Emails', text: 'Your templates, campaigns and follow-ups, and every email sent: to whom, from which mailbox, when, its text, and whether it failed.' },
          { name: 'Replies', text: <>Who wrote it, the subject, the text, the time and what you answered here. <Link to={{ hash: 'google' }}>Your Google account</Link> and <Link to={{ hash: 'other-mailboxes' }}>Mailboxes that aren’t Gmail</Link> explain which messages we keep.</> },
          { name: 'Opens and clicks', text: 'How often a campaign email was opened and its links were clicked. Those emails contain a tiny hidden image, and their links pass through our server. We only count: we don’t keep the reader’s location or device.' },
          { name: 'Quick Send', text: 'The list, text and settings you’re working on, with your device’s IP address, so you can carry on later.' },
          { name: 'AI settings', text: 'The AI service and key you add, and the rules you write for it.' },
          { name: 'Technical logs', text: 'Our server notes requests and sent emails, including the addresses involved, so we can find and fix faults.' },
        ]}
      />
    ),
  },
  {
    id: 'google',
    title: 'Your Google account',
    body: (
      <>
        <p>Signing in shares your name, email address and profile picture with us. Connecting a Gmail mailbox asks Google for two more permissions:</p>
        <Facts
          items={[
            { name: 'Send email on your behalf', text: <>Sends the campaigns, follow-ups, test emails and replies you set up, from your own address. Google calls this <code>gmail.send</code>.</> },
            {
              name: 'View your email messages',
              text: (
                <>
                  Finds replies, so follow-ups stop and you can read them in Peak Xender. About every five minutes, and when you press Check now in the Inbox, we open the
                  unread messages in your inbox and spam folder to see who sent them. We also check which messages from the last 30 days answer an email you sent here, and open
                  those even if you’ve already read them. We save the answers, and messages from your contacts and from people you’ve emailed here. We skip the rest and never
                  save them. When an email you sent here comes back because the address doesn’t exist, we remember that address, so you don’t email it again. With the same
                  permission we check every few hours that the mailbox still works, and see which other addresses you verified in Gmail under “Send mail as”, with their
                  names, so you can send from them. Google calls this <code>gmail.readonly</code>.
                </>
              ),
            },
          ]}
        />
        <p>Peak Xender can’t change or delete anything in your Gmail, and doesn’t ask for your Google Contacts, Calendar or Drive.</p>
        <p>
          Peak Xender’s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" {...outside}>Google API Services User Data Policy</a>, including the Limited Use
          requirements. That means we use it only for the features above, and we don’t sell it, use it for advertising or train AI models with it. Nobody here reads it
          unless you ask us to look into something, we have to investigate abuse or a security problem, or the law requires it.
        </p>
        <p>
          You can take this access back at any time. Remove the mailbox in Peak Xender, which deletes its keys, or withdraw the permission in your{' '}
          <a href="https://myaccount.google.com/permissions" {...outside}>Google Account</a>.
        </p>
      </>
    ),
  },
  {
    id: 'other-mailboxes',
    title: 'Mailboxes that aren’t Gmail',
    body: (
      <>
        <p>
          When you connect one with its SMTP details, we also try to sign in to its incoming server with the same username and password, to find replies. If that works, or if you fill in that
          server yourself, we look for new messages in the inbox and spam folder about every five minutes, and when you press Check now in the Inbox. The first time we go back 30 days.
        </p>
        <p>
          Of each new message we first read only the headers, such as who sent it, the subject and which email it answers. We open and save it only if it answers an email you
          sent here, or comes from one of your contacts or someone you’ve emailed here. We also open notices that an email came back, and remember the address that doesn’t
          exist. We don’t open or save the rest. We only read: nothing in the mailbox is changed, deleted or marked as read.
        </p>
        <p>To stop this, choose Set up replies in the mailbox’s menu and then Stop reading replies, or remove the mailbox.</p>
      </>
    ),
  },
  {
    id: 'protection',
    title: 'How we protect it',
    body: (
      <ul>
        <li>Mailbox passwords, Google keys and AI keys are encrypted (AES-256) before they’re saved, and never shown in full again.</li>
        <li>Each customer’s data is kept apart. Other customers can’t see your contacts, emails or mailboxes.</li>
        <li>Our admin pages show account names and totals, such as how many emails were sent today. They don’t show your contacts, emails or replies.</li>
      </ul>
    ),
  },
  {
    id: 'others',
    title: 'Who else handles it',
    body: (
      <>
        <p>These services do part of the work, and get only what they need for it:</p>
        <Facts
          items={[
            { name: 'Google', text: 'Sends and reads email for Gmail mailboxes, and signs you in. Our pages also load their fonts from Google, which shows Google your IP address. If you choose a web font for an email, some mail apps load it from Google in the same way.' },
            { name: 'Your mail servers', text: 'Send your emails and give us the replies, if you connect a mailbox that isn’t Gmail.' },
            { name: 'Netlify, Supabase', text: 'Run our website and store our database.' },
            {
              name: 'Your AI service',
              text: 'Only if you add an AI key, and only when you press an AI button. It gets the text you’re working on and your AI rules. For a reply it also gets the message you’re answering and what you’ve saved about that contact. Your own agreement with that service applies.',
            },
          ]}
        />
      </>
    ),
  },
  {
    id: 'deleting',
    title: 'How long we keep it, and how to delete it',
    body: (
      <>
        <Facts
          items={[
            { name: 'Contacts, templates and campaigns', text: 'Until you delete them. The log of who was emailed and when stays until you delete your account.' },
            { name: 'Mailboxes', text: 'Removing a mailbox deletes its password or keys at once. The emails it sent and the replies to them stay in your history.' },
            { name: 'Replies and history', text: 'Until you delete your account.' },
            { name: 'Your account', text: <>You delete it on <Link to="/account">your account page</Link>, where you can download a copy of your data first. It removes everything in your account from our database at once, and can’t be undone.</> },
            { name: 'Technical logs', text: 'Our hosting company clears them by itself, usually within a week.' },
            { name: 'In your browser', text: 'It remembers that you’re signed in, your theme, and your Quick Send list and history. Clearing this site’s data in your browser removes them.' },
          ]}
        />
        <p>Our database provider’s backups can hold deleted data for up to 30 days more.</p>
        <p>If you want something deleted that you can’t delete yourself, such as a single reply, write to us and we’ll do it.</p>
      </>
    ),
  },
  {
    id: 'recipients',
    title: 'If you got an email sent with Peak Xender',
    body: (
      <>
        <p>
          Our customers choose whom they email and are responsible for those emails. To stop a sender’s emails, use the Unsubscribe button most mail apps show, or reply
          and ask them to stop. You can also <Link to="/report-abuse">report a sender to us</Link>.
        </p>
        <p>
          In that customer’s account we keep your address and what they entered about you, the emails they sent you, how often those were opened or clicked, and your
          replies. To see or delete it, ask the sender or write to us.
        </p>
      </>
    ),
  },
  {
    id: 'contact',
    title: 'Changes and contact',
    body: (
      <>
        <p>When we change how we handle data, we update this page. We’ll ask you before we use data from Google in a new way.</p>
        <p>
          For questions, or a request about your data, write to <a href={supportLink()}>{SUPPORT_EMAIL}</a>. This policy covers Peak Xender at{' '}
          <a href="https://send.peakconix.site/">send.peakconix.site</a>.
        </p>
      </>
    ),
  },
];

export default function Privacy() {
  return (
    <>
      <SEO
        title="Privacy Policy"
        description={DESCRIPTION}
        keywords={['Peak Xender privacy policy', 'Gmail permissions', 'delete my data']}
        schema={{ '@context': 'https://schema.org', '@type': 'WebPage', name: 'Privacy Policy - Peak Xender', description: DESCRIPTION }}
      />
      <ReadingPage
        title="Privacy Policy"
        intro="What Peak Xender keeps about you, what it’s used for, who else handles it, and how to delete it."
        updated="29 December 2026"
        sections={SECTIONS}
      />
    </>
  );
}
