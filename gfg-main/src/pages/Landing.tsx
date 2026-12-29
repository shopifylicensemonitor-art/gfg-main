import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { SEO } from '@/components/SEO';
import { InboxGraphic, RampGraphic, ThreadGraphic } from '@/components/public/FeatureGraphics';
import { PlaceholderDemo } from '@/components/public/PlaceholderDemo';
import { PublicFooter } from '@/components/public/PublicFooter';
import { PublicHeader } from '@/components/public/PublicHeader';
import { Seen } from '@/components/public/Seen';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const FEATURES = [
  {
    title: 'A pace your mailbox can handle',
    text: 'A new mailbox starts at 20 emails a day and grows to its limit over three weeks, with one to three minutes between emails.',
    graphic: <RampGraphic />,
  },
  {
    title: 'Follow-ups that know when to stop',
    text: 'Each follow-up continues the same conversation. When the person replies or unsubscribes, the ones still waiting are cancelled.',
    graphic: <ThreadGraphic />,
  },
  {
    title: 'Every reply in one inbox',
    text: 'Replies to all your mailboxes arrive in one place. Answer there, or start from an AI draft using your own AI key.',
    graphic: <InboxGraphic />,
  },
];

const STEPS = [
  { title: 'Connect a mailbox', text: 'Allow Peak Xender to send from your Gmail, or add another mailbox with its SMTP details.' },
  { title: 'Import your contacts', text: 'Upload a CSV or paste addresses. Each column becomes a placeholder you can use in the email.' },
  { title: 'Write, test and launch', text: 'Write one email and up to five follow-ups, choose the hours they may go out, and send yourself a test first.' },
];

const GOOGLE = [
  {
    title: 'Send email on your behalf',
    text: <>Sends the campaigns, quick emails and replies you set up, from your own address. Google calls this <code>gmail.send</code>.</>,
  },
  {
    title: 'View your email messages',
    text: <>Finds replies, so follow-ups can stop. About every five minutes it checks your unread mail and saves only messages from your contacts and people you have emailed. The rest is skipped and never saved. Google calls this <code>gmail.readonly</code>.</>,
  },
  {
    title: 'What it can’t do',
    text: 'Change or delete anything in Gmail, or open your Google Contacts, Calendar or Drive.',
  },
  {
    title: 'Your data stays in your account',
    text: 'Other customers can’t see your contacts, campaigns or mailboxes. You can download your data or delete your account yourself.',
  },
];

const QUESTIONS = [
  {
    q: 'Do the emails really come from my address?',
    a: 'Yes. A Gmail mailbox sends through Gmail itself, so every email is also in your Sent folder. Any other mailbox sends through its own mail server.',
  },
  {
    q: 'Who may I email?',
    a: 'People who have a reason to hear from you, such as customers, people who asked, or a business you can really help. Google doesn’t allow unwanted bulk email from Gmail and can block a mailbox for it. If you write to people who don’t know you yet, use a mailbox at your own domain, keep the list short and follow the law where they live.',
  },
  {
    q: 'What does it cost?',
    a: 'Nothing for now, and you don’t need a card. Later there will be a free plan and one paid plan. The Pricing page shows what we plan to ask.',
  },
  {
    q: 'How many emails can I send a day?',
    a: 'You set a daily limit for each mailbox. A new mailbox starts at 20 a day and grows to its limit over 21 days. If you connect more than one, each campaign is shared between them.',
  },
  {
    q: 'Will my emails land in the inbox?',
    a: 'No tool can promise inbox placement. What helps is built in: a slow start for new mailboxes, random gaps between emails, an unsubscribe option on every campaign email, and a check of your text for things spam filters dislike.',
  },
  {
    q: 'Can I use a mailbox that isn’t Gmail?',
    a: 'Yes, most mailboxes with SMTP details can send, such as one at your own domain. We also look for where its replies come in, so they show up here and stop the follow-ups. Outlook.com and Microsoft 365 usually don’t allow this way of connecting any more.',
  },
  {
    q: 'What can I import?',
    a: 'Any CSV file, even one without a header row, or a pasted list of addresses. Before you send, you can check a list for typos, throwaway addresses and domains that can’t receive mail.',
  },
  {
    q: 'How is my account protected?',
    a: 'You sign in with Google, so there is no extra password to lose. Your account page shows every device you’re signed in on, and lets you sign out the others.',
  },
];

/** The real dashboard with sample data. Only the picture for the current theme and screen is downloaded. */
function AppShot({ name, width, height, className }: { name: 'desktop' | 'phone'; width: number; height: number; className?: string }) {
  const alt = 'The Peak Xender dashboard with sample data: emails sent today, replies, active campaigns and mailboxes';
  const shared = { alt, width, height, loading: 'lazy' as const };
  return (
    <>
      <img {...shared} src={`/app-${name}-light.webp`} className={cn('h-auto dark:hidden', className)} />
      <img {...shared} src={`/app-${name}-dark.webp`} className={cn('hidden h-auto dark:block', className)} />
    </>
  );
}

/** Its place in the page's first moment (index.css). */
const after = (i: number) => ({ '--i': i }) as CSSProperties;

function Section({ id, title, intro, className, children }: { id?: string; title: string; intro?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('mx-auto max-w-6xl scroll-mt-16 px-4 py-12 sm:px-6 lg:py-16', className)}>
      <h2 className="text-balance !text-2xl font-semibold tracking-tight text-foreground sm:!text-3xl">{title}</h2>
      {intro && <p className="mt-3 max-w-[60ch] text-pretty text-base leading-relaxed text-muted-foreground">{intro}</p>}
      {children}
    </section>
  );
}

export default function Landing() {
  const signedIn = Boolean(localStorage.getItem('auth_token'));
  const { hash, key } = useLocation();

  // The header's links point at sections, from this page and from other public pages.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, key]);

  const start = (
    <Button asChild variant="cta" size="lg" className="w-full text-base sm:w-auto">
      <Link to={signedIn ? '/dashboard' : '/login'}>{signedIn ? 'Open your dashboard' : 'Get started'}</Link>
    </Button>
  );

  return (
    <div className="min-h-screen text-foreground">
      <SEO
        title="Peak Xender - Personal email campaigns with follow-ups that stop on reply"
        description="Send personal email campaigns from your own mailbox. Peak Xender follows up with people who stay quiet, stops when they reply, and brings the answers into one inbox."
        keywords={['Peak Xender', 'email campaigns', 'email follow-ups', 'send from your own mailbox', 'mail merge']}
        canonicalUrl="https://send.peakconix.site/"
        schema={[
          {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            'name': 'Peak Xender',
            'url': 'https://send.peakconix.site/',
            'description': 'Personal email campaigns with follow-ups that stop on reply.'
          },
          {
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            'name': 'Peak Xender',
            'applicationCategory': 'BusinessApplication',
            'operatingSystem': 'Web, Android, Desktop',
            'offers': {
              '@type': 'Offer',
              'price': '0.00',
              'priceCurrency': 'USD'
            }
          },
          {
            '@context': 'https://schema.org',
            '@type': 'Organization',
            'name': 'Peak Xender',
            'url': 'https://send.peakconix.site/',
            'logo': 'https://peakxender.netlify.app/icon-512.png'
          }
        ]}
      />
      <PublicHeader signedIn={signedIn} />

      <main id="main-content">
        {/* On a phone this fills the first screen, with the button within thumb reach. */}
        <div className="overflow-hidden">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:grid lg:grid-cols-[31rem_minmax(0,1fr)] lg:items-center lg:gap-14 lg:py-20">
            <div className="flex flex-col pb-6 max-sm:min-h-[calc(100svh-4rem)] sm:py-14 lg:py-0">
              <div className="flex flex-col justify-center max-sm:flex-1 max-sm:py-6">
                {/* "!" because index.css shrinks every heading on phones. */}
                <h1 className="reveal max-w-[18ch] text-balance !text-[2.5rem] font-semibold leading-[1.08] tracking-tight sm:!text-5xl lg:!text-[3.25rem]">
                  Personal email campaigns, with <span className="whitespace-nowrap">follow-ups</span> that stop on reply
                </h1>
                <p style={after(1)} className="reveal mt-5 max-w-[46ch] text-base leading-relaxed text-muted-foreground sm:text-lg">
                  Peak Xender sends from your own mailbox, one email at a time, follows up with people who stay quiet, and brings the replies into one inbox.
                </p>
              </div>
              <div style={after(2)} className="reveal sm:mt-8">
                {start}
                <p className="mt-3 text-center text-sm text-muted-foreground sm:text-left">
                  Free for now, no card needed. <Link to="/pricing" className="-my-3 inline-block py-3 font-medium text-link hover:underline">See pricing</Link>
                </p>
                {!signedIn && (
                  <p className="mt-1 text-center text-sm text-muted-foreground sm:hidden">
                    Already have an account? <Link to="/login" className="inline-block px-1 py-3 font-medium text-link">Sign in</Link>
                  </p>
                )}
              </div>
            </div>
            <figure style={after(3)} className="reveal hidden lg:block">
              <AppShot name="desktop" width={1680} height={1110} className="w-[54rem] max-w-none rounded-xl border border-border shadow-2xl" />
              <figcaption className="mt-3 text-sm text-muted-foreground">The dashboard, with sample data</figcaption>
            </figure>
          </div>
        </div>

        <Section id="features" title="Send, follow up, reply">
          <div className="mt-6 grid gap-4 lg:mt-8 lg:grid-cols-[1fr_1.2fr_1fr]">
            {FEATURES.map((f) => (
              <article key={f.title} className="flex flex-col gap-6 rounded-xl border border-border bg-card p-5">
                <div>
                  <h3 className="text-lg font-semibold tracking-tight">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.text}</p>
                </div>
                <Seen className="mt-auto">{f.graphic}</Seen>
              </article>
            ))}
          </div>
        </Section>

        <Section
          title="Your day on one screen"
          intro="What went out, who answered, and anything that needs you. You choose which parts show, and in what order."
          className="lg:hidden"
        >
          <figure className="mt-6">
            <AppShot name="phone" width={750} height={1500} className="mx-auto w-full max-w-sm rounded-xl border border-border" />
            <figcaption className="mt-3 text-center text-sm text-muted-foreground">The dashboard, with sample data</figcaption>
          </figure>
        </Section>

        <Section id="how-it-works" title="Three steps to your first campaign">
          <ol className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-3 lg:gap-10">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-foreground">{i + 1}</span>
                <div className="pt-1">
                  <h3 className="text-base font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section
          id="demo"
          title="Try it on a sample contact"
          intro="Pick a person, change the words, and see the email they would get. Nothing is sent."
        >
          <div className="mt-6 lg:mt-8"><PlaceholderDemo /></div>
        </Section>

        <Section
          id="security"
          title="How Peak Xender uses your Google account"
          intro="Connecting a Gmail mailbox asks Google for two permissions. This is what each one is for."
        >
          <dl className="mt-6 grid gap-x-10 gap-y-7 lg:mt-8 lg:grid-cols-2">
            {GOOGLE.map((g) => (
              <div key={g.title}>
                <dt className="text-base font-semibold">{g.title}</dt>
                <dd className="mt-1.5 max-w-[60ch] text-sm leading-relaxed text-muted-foreground">{g.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-8 max-w-[70ch] text-sm leading-relaxed text-muted-foreground">
            You can take back this access at any time in your{' '}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="font-medium text-link hover:underline">Google Account</a>.
            The <Link to="/privacy" className="font-medium text-link hover:underline">Privacy Policy</Link> and{' '}
            <Link to="/terms" className="font-medium text-link hover:underline">Terms of Service</Link> have the details.
          </p>
        </Section>

        <Section id="faq" title="Questions">
          <div className="mt-4 divide-y divide-border border-y border-border lg:mt-6">
            {QUESTIONS.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-control py-4 text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="max-w-[70ch] pb-5 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </Section>

        <Section title="Start with one mailbox and a short list" className="pb-20 lg:pb-24">
          <div className="mt-6">{start}</div>
        </Section>
      </main>

      <PublicFooter />
    </div>
  );
}
