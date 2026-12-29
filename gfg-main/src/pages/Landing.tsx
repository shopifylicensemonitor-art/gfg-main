import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { SEO } from '@/components/SEO';
import { PlaceholderDemo } from '@/components/public/PlaceholderDemo';
import { PublicFooter } from '@/components/public/PublicFooter';
import { PublicHeader } from '@/components/public/PublicHeader';
import { Landscape } from '@/components/public/scene/Landscape';
import { Story } from '@/components/public/scene/Story';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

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

/** Its place in the page's first moment (index.css). */
const after = (i: number) => ({ '--i': i }) as CSSProperties;

function Section({ id, title, intro, className, children }: { id?: string; title: string; intro?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('mx-auto max-w-6xl scroll-mt-16 px-4 py-20 sm:px-6 lg:py-32', className)}>
      <h2 className="max-w-[20ch] text-balance !text-[2rem] font-semibold !leading-[1.05] tracking-tight sm:!text-5xl">{title}</h2>
      {intro && <p className="mt-4 max-w-[52ch] text-pretty text-base leading-relaxed text-white/80 sm:text-lg">{intro}</p>}
      {children}
    </section>
  );
}

/** The app itself: lies back in the landscape and stands up as you reach it. */
function AppMoment() {
  const box = useRef<HTMLDivElement>(null);
  const calm = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: box, offset: ['start end', 'center center'] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [38, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.82, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [90, 0]);
  const alt = 'The Peak Xender dashboard with sample data: emails sent today, replies, active campaigns and mailboxes';
  return (
    <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:py-32">
      <h2 className="mx-auto max-w-[18ch] text-balance text-center !text-[2rem] font-semibold !leading-[1.05] tracking-tight sm:!text-5xl">Your whole day on one screen</h2>
      <p className="mx-auto mt-4 max-w-[48ch] text-pretty text-center text-base leading-relaxed text-white/80 sm:text-lg">What went out, who answered, and anything that needs you.</p>
      <div ref={box} className="mt-10 [perspective:1400px] lg:mt-16">
        <motion.figure style={calm ? undefined : { rotateX, scale, y }} className="origin-bottom">
          <img src="/app-phone-dark.webp" alt={alt} width={750} height={1500} loading="lazy" className="mx-auto h-auto w-full max-w-[20rem] rounded-[2rem] border border-white/15 shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] md:hidden" />
          <img src="/app-desktop-dark.webp" alt={alt} width={1680} height={1110} loading="lazy" className="hidden h-auto w-full rounded-2xl border border-white/15 shadow-[0_50px_120px_-40px_rgba(0,0,0,0.9)] md:block" />
          <figcaption className="mt-4 text-center text-sm text-white/75">The dashboard, with sample data</figcaption>
        </motion.figure>
      </div>
    </section>
  );
}

const PROMISE = 'Your mailbox stays yours. Peak Xender sends the emails you write and looks for the answers. It can’t change or delete anything in your Gmail, and it only keeps mail from people you’ve added or emailed.'.split(' ');

function Word({ way, i, children }: { way: MotionValue<number>; i: number; children: string }) {
  const from = i / PROMISE.length;
  const opacity = useTransform(way, [from, from + 0.08], [0.5, 1]);
  return <motion.span style={{ opacity }}>{children} </motion.span>;
}

/** The promise, read out by your scrolling. */
function MailboxPromise() {
  const box = useRef<HTMLParagraphElement>(null);
  const calm = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: box, offset: ['start 85%', 'end 45%'] });
  return (
    <p ref={box} className="max-w-[24ch] text-pretty text-[2rem] font-semibold leading-[1.16] tracking-tight sm:max-w-[26ch] sm:text-5xl lg:text-[3.5rem]">
      {calm ? PROMISE.join(' ') : PROMISE.map((w, i) => <Word key={i} way={scrollYProgress} i={i}>{w}</Word>)}
    </p>
  );
}

export default function Landing() {
  const signedIn = Boolean(localStorage.getItem('auth_token'));
  const { hash, key } = useLocation();

  // The header's links point at sections, from this page and from other public pages.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, key]);

  const hero = useRef<HTMLDivElement>(null);
  const calm = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: hero, offset: ['start start', 'end start'] });
  const y = useTransform(scrollYProgress, [0, 1], ['0vh', '22vh']);
  const opacity = useTransform(scrollYProgress, [0, 0.55], [1, 0]);

  const start = (
    <Button asChild variant="cta" size="lg" className="h-[3.25rem] w-full bg-white px-9 text-base text-[#04202f] hover:bg-white/90 sm:w-auto md:h-[3.25rem]">
      <Link to={signedIn ? '/dashboard' : '/login'}>{signedIn ? 'Open your dashboard' : 'Get started'}</Link>
    </Button>
  );

  return (
    <div className="dark world relative min-h-screen overflow-x-clip bg-[#030e18] text-foreground">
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
      <Landscape />
      <PublicHeader signedIn={signedIn} overScene />

      <main id="main-content" className="relative z-10">
        <div ref={hero} className="relative flex min-h-[100svh] flex-col px-4 pb-[13svh] pt-20 sm:px-6">
          <motion.div style={calm ? undefined : { y, opacity }} className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-start justify-center lg:items-center lg:text-center">
            {/* "!" because index.css shrinks every heading on phones. */}
            <h1 className="reveal text-balance !text-[2.9rem] font-semibold !leading-[0.98] tracking-[-0.035em] sm:!text-7xl sm:max-w-[15ch] lg:!text-[clamp(4.5rem,11.5vh,6.25rem)]">
              <span className="whitespace-nowrap">Follow-ups</span> that stop when they reply
            </h1>
            <p style={after(1)} className="reveal mt-6 max-w-[44ch] text-pretty text-lg leading-relaxed text-white/85 lg:mt-8 lg:text-xl">
              Peak Xender sends personal email campaigns from your own mailbox, keeps in touch with people who stay quiet, and brings every answer into one inbox.
            </p>
            <div style={after(2)} className="reveal mt-8 w-full sm:w-auto lg:mt-10">
              {start}
              <p className="mt-3 text-center text-sm text-white/80">
                Free for now, no card needed. <Link to="/pricing" className="-my-3 inline-block py-3 font-medium text-white underline underline-offset-4">See pricing</Link>
              </p>
            </div>
          </motion.div>
        </div>

        <section id="how-it-works" className="scroll-mt-0"><Story /></section>

        <AppMoment />

        <Section
          id="demo"
          title="Try it on someone"
          intro="Pick a person, change the words, and see the email they would get. Nothing is sent."
        >
          <div className="mt-8 lg:mt-12"><PlaceholderDemo /></div>
        </Section>

        <section id="security" className="mx-auto max-w-6xl scroll-mt-16 px-4 py-20 sm:px-6 lg:py-32">
          <h2 className="sr-only">How Peak Xender uses your Google account</h2>
          <MailboxPromise />
          <p className="mt-16 text-lg text-white/85 lg:mt-24">Connecting Gmail asks Google for two permissions. This is what each one is for.</p>
          <dl className="mt-8 grid gap-x-16 gap-y-8 lg:grid-cols-2">
            {GOOGLE.map((g) => (
              <div key={g.title}>
                <dt className="text-lg font-semibold">{g.title}</dt>
                <dd className="mt-2 max-w-[60ch] text-base leading-relaxed text-white/80">{g.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-10 max-w-[70ch] text-base leading-relaxed text-white/80">
            You can take back this access at any time in your{' '}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" className="font-medium text-white underline underline-offset-4">Google Account</a>.
            The <Link to="/privacy" className="font-medium text-white underline underline-offset-4">Privacy Policy</Link> and{' '}
            <Link to="/terms" className="font-medium text-white underline underline-offset-4">Terms of Service</Link> have the details.
          </p>
        </section>

        <Section id="faq" title="Good questions">
          <div className="mt-8 divide-y divide-white/20 border-y border-white/20 lg:mt-12">
            {QUESTIONS.map((f) => (
              <details key={f.q} className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-control py-5 text-lg font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-white/75 transition-transform group-open:rotate-180" />
                </summary>
                <p className="max-w-[70ch] pb-6 text-base leading-relaxed text-white/85">{f.a}</p>
              </details>
            ))}
          </div>
        </Section>

        {/* The sun comes up as this screen does (drawLandscape.ts looks for data-dawn). */}
        <section data-dawn className="flex min-h-[78svh] flex-col items-center px-4 pt-[18svh] lg:min-h-[88svh] text-center sm:px-6">
          <h2 className="max-w-[13ch] text-balance !text-[2.75rem] lg:max-w-[20ch] font-semibold !leading-none tracking-[-0.03em] sm:!text-7xl">Start with one mailbox and a short list</h2>
          <div className="mt-8 w-full sm:w-auto lg:mt-10">{start}</div>
        </section>
      </main>

      <div className="relative z-10 bg-[#030e18]"><PublicFooter /></div>
    </div>
  );
}
