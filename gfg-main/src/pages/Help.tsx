import { Link } from 'react-router-dom';
import { SEO } from '@/components/SEO';
import { Facts, ReadingPage } from '@/components/public/ReadingPage';

const DESCRIPTION = 'How to use Peak Xender: connect a mailbox, add people, write an email with follow-ups, send it at your pace and answer the replies.';

/** Shown on the page and given to search engines, so the two always say the same. */
const QUESTIONS = [
  { q: 'Does my phone or computer have to stay on?', a: 'Not for campaigns: they run on our server. Emails you send with Quick Send in your own email app do need you there.' },
  { q: 'How many emails can I send a day?', a: 'Free Gmail allows about 500 a day and Google Workspace about 2,000. A new mailbox starts at 20 a day here and grows over three weeks, because a sudden burst from a quiet mailbox looks like spam.' },
  { q: 'Why did my email land in spam?', a: 'Often because the mailbox or its domain is new, the list has many wrong addresses, or the text reads like an advert. Start small, check your list first, write as you would to one person, and email only people who have a reason to hear from you.' },
  { q: 'Can I change a campaign after it has started?', a: 'You can pause, resume or stop it at any time. To change the text, choose Duplicate in its menu and edit the copy.' },
  { q: 'What happens when someone replies?', a: 'Their follow-ups stop by themselves, and the reply shows up in your Inbox here. If a mailbox’s replies don’t come in yet, Sender Accounts says so.' },
  { q: 'Can I put it on my phone’s home screen?', a: 'Yes. On an iPhone, open Share in Safari and choose Add to Home Screen. On Android, open Chrome’s menu and choose Install app or Add to Home screen.' },
  { q: 'Can I take my data with me or delete it?', a: 'Yes, both on your account page. Deleting your account removes everything in it at once.' },
];

const SECTIONS = [
  {
    id: 'start',
    title: 'Your first campaign',
    body: (
      <>
        <ol className="list-decimal space-y-2 pl-5">
          <li><strong>Connect a mailbox</strong> in <Link to="/accounts">Sender Accounts</Link>. Emails go out from it.</li>
          <li><strong>Add people</strong> in <Link to="/contacts">Contacts</Link>, from a file or by pasting, and check their addresses.</li>
          <li><strong>Write the email</strong> in a new <Link to="/campaigns">campaign</Link>, and its follow-ups if you want them.</li>
          <li><strong>Send yourself a test</strong> and read it on your phone.</li>
          <li><strong>Launch it.</strong> The last step shows who gets it, from which mailbox and when it’s done.</li>
        </ol>
        <p>Begin with 10 or 20 people. You’ll see early what works, and mistakes stay small.</p>
      </>
    ),
  },
  {
    id: 'mailboxes',
    title: 'Connecting a mailbox',
    body: (
      <>
        <Facts
          items={[
            { name: 'Gmail', text: 'Press Connect Gmail and allow both permissions Google asks for: one to send, one to find replies.' },
            { name: 'Any other mailbox', text: 'Press Connect SMTP and fill in what your provider calls its outgoing or SMTP server. Many want an app password instead of your normal one. Outlook.com and Microsoft 365 usually don’t allow this way of connecting any more.' },
          ]}
        />
        <p>
          <strong>Replies to other mailboxes.</strong> When you connect one, we look for the server its mail comes in on and use the same username and password. If we can’t
          find it, the mailbox can still send, and we ask you for the incoming or IMAP server. You can add or change it later with Set up replies in the mailbox’s menu.
        </p>
        <p>
          Every few hours we check that each mailbox still works. The page shows when that last happened, and you can do it yourself with Check now in the mailbox’s menu.
          If Google or your provider stops letting us in, for example after you change your password, you’ll see Reconnect. Emails wait until you do, and none are lost.
        </p>
      </>
    ),
  },
  {
    id: 'addresses',
    title: 'Other addresses and forwarding',
    body: (
      <>
        <p>You can send from another address of yours, such as sales@ your domain, through a Gmail you connected.</p>
        <ol className="list-decimal space-y-2 pl-5">
          <li>In Gmail on a computer, open Settings, See all settings, Accounts and Import. In Google Workspace it’s called Accounts.</li>
          <li>Under “Send mail as”, add the address and follow the steps until Gmail says it’s verified.</li>
          <li>Here, open Name and addresses on the mailbox and choose it under Send from.</li>
        </ol>
        <p>Addresses you set up in Gmail earlier are already in that list. When you connect a new mailbox, it starts with the one Gmail uses by default.</p>
        <p>
          <strong>Where answers go.</strong> We read answers in the mailboxes you connected. If mail to sales@ is forwarded to one of them, nothing more is needed:
          answers show up here, and follow-ups stop. If it isn’t forwarded, choose the mailbox’s own address under Answers go to. We also recognise most people who answer from a
          different address than the one you wrote to.
        </p>
      </>
    ),
  },
  {
    id: 'people',
    title: 'Adding people and checking addresses',
    body: (
      <>
        <p>Add a CSV or text file, or paste addresses. From Excel or Google Sheets, save as CSV first. Every column is kept. If we aren’t sure what a column is, we ask.</p>
        <p>Emails to addresses that don’t exist come back, and many of those make your next emails more likely to land in spam. So check a list before you use it:</p>
        <Facts
          items={[
            { name: 'Valid', text: 'It’s written correctly and its domain takes email. Only a real email can show whether that exact person is there.' },
            { name: 'Risky', text: 'It may work, but something is odd: a throwaway address, a name like noreply, or a spelling that provider doesn’t normally allow. Open the person to see why.' },
            { name: 'Invalid', text: 'It can’t work, for example because of a typing mistake. Campaigns skip these.' },
          ]}
        />
        <p>When we can tell what was meant, such as gmail.com for gmial.com, the person’s page has a button that corrects it. If an email comes back because the address doesn’t exist, we remember that and don’t send to it again.</p>
      </>
    ),
  },
  {
    id: 'writing',
    title: 'Writing the email',
    body: (
      <>
        <p>Tap a chip above the message to put in something that’s different for each person. You can also type it:</p>
        <Facts
          items={[
            { name: <code>{'{{first_name}}'}</code>, text: 'The person’s first name. If you don’t have it, the part of their address before the @.' },
            { name: <code>{'{{store_name}}'}</code>, text: 'Their store or company. If you don’t have it, their domain.' },
            { name: <code>{'{{city|your area}}'}</code>, text: 'Any column of your list by its name, and after the line what to say when it’s empty.' },
            { name: <code>{'{Hi|Hello}'}</code>, text: 'One of these, picked at random for each person.' },
            { name: <code>{'{{unsubscribe_link}}'}</code>, text: 'A link to stop getting your emails.' },
          ]}
        />
        <p>
          <strong>Fonts.</strong> The fonts under “Every mail app” look the same for everyone. Web fonts, and your own from Google Fonts, show in Apple Mail and a few other
          apps. Gmail and Outlook show the closest common font instead, so check that your email looks good both ways.
        </p>
        <p><strong>AI.</strong> With your own AI key, added in Settings under AI &amp; rules, the AI button can write a first draft, change the text or suggest subjects. Read it before you send it.</p>
        <p><strong>Test it.</strong> A test goes to any address you type, from one of your mailboxes or in your own email app.</p>
      </>
    ),
  },
  {
    id: 'follow-ups',
    title: 'Follow-ups and pace',
    body: (
      <>
        <p>A campaign can have up to five follow-ups. Each waits as long as you choose and goes only to people who haven’t replied or unsubscribed.</p>
        <p>
          Emails go out one at a time with a random wait between them, within the hours you set. New mailboxes warm up: 20 a day at first, a little more each day for three
          weeks. Change both with Pace on the mailbox. With several mailboxes, they take turns, and one person hears from the same mailbox each time.
        </p>
      </>
    ),
  },
  {
    id: 'replies',
    title: 'Reading and answering replies',
    body: (
      <>
        <p>We look for new replies about every five minutes, also in your spam folder. Press Check now in the <Link to="/inbox">Inbox</Link> to look right away.</p>
        <p>Your answer goes out from the address they wrote to and stays in the same conversation. Someone who asks you to stop can be put on your Do not contact list from there or in Contacts.</p>
      </>
    ),
  },
  {
    id: 'quick-send',
    title: 'Quick Send',
    body: (
      <p>
        For a short list, without a campaign. <Link to="/send">Quick Send</Link> sends from your connected mailboxes, or opens each email already written in your own email app, where you press
        Send. It keeps your place, so you can leave and carry on later.
      </p>
    ),
  },
  {
    id: 'look',
    title: 'Making it yours',
    body: <p>In <Link to="/settings/layout">Settings, Layout</Link> you choose dark, light or the same as your device, your own colour, and warmer colours for long or late hours. You can also choose what the home page and the menu show.</p>,
  },
  {
    id: 'questions',
    title: 'Questions',
    body: <>{QUESTIONS.map(({ q, a }) => <div key={q}><h3 className="font-semibold">{q}</h3><p className="mt-1 text-muted-foreground">{a}</p></div>)}<p>Something else? <Link to="/contact">Write to us</Link>.</p></>,
  },
];

export default function Help() {
  return (
    <>
      <SEO
        title="Guide"
        description={DESCRIPTION}
        keywords={['Peak Xender guide', 'send mail as Gmail alias', 'email follow-ups', 'check email addresses']}
        schema={{
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: QUESTIONS.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        }}
      />
      <ReadingPage title="Guide" intro="From connecting your mailbox to answering the first reply." sections={SECTIONS} />
    </>
  );
}
