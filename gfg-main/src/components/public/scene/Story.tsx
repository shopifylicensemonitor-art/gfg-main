import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform, type MotionValue } from 'framer-motion';
import { Check } from 'lucide-react';
import { InboxGraphic, ThreadGraphic } from '@/components/public/FeatureGraphics';
import { cn } from '@/lib/utils';

const CHAPTERS = [
  { title: 'Write it once', text: 'One email, with a gap where the personal part goes. Peak Xender fills it in, so Maya, Omar and Iris each get their own.' },
  { title: 'It leaves at a human pace', text: 'One at a time, minutes apart, in the hours you choose. A new mailbox starts at 20 a day and grows over three weeks.' },
  { title: 'Silence gets a follow-up', text: 'If someone doesn’t answer, the next email carries on the same conversation, up to five times.' },
  { title: 'Maya replies, and it stops', text: 'The follow-up that was still waiting for Maya is cancelled. Someone who has answered gets no more follow-ups.' },
  { title: 'Every answer in one inbox', text: 'Replies to all your mailboxes come together here. Answer them, and carry on with your day.' },
];
/** Where on the way each chapter begins. */
const STARTS = [0, 0.22, 0.42, 0.61, 0.81, 1];

type Way = MotionValue<number>;

function Chapter({ way, i }: { way: Way; i: number }) {
  const [from, to] = [STARTS[i], STARTS[i + 1]];
  const first = i === 0;
  const last = i === CHAPTERS.length - 1;
  const at = [from - 0.025, from + 0.025, to - 0.035, to - 0.005];
  const opacity = useTransform(way, at, [first ? 1 : 0, 1, 1, last ? 1 : 0]);
  const y = useTransform(way, at, [first ? 0 : 36, 0, 0, last ? 0 : -36]);
  return (
    <motion.li style={{ opacity, y }} className="absolute inset-x-0 top-0 lg:top-1/2 lg:-translate-y-1/2">
      <div className="lg:-translate-y-1/2">
        <h3 className="text-balance !text-[1.875rem] font-semibold !leading-[1.05] tracking-tight sm:!text-[2.25rem] lg:!text-[3.25rem]">{CHAPTERS[i].title}</h3>
        <p className="mt-3 max-w-[40ch] text-pretty text-base leading-relaxed text-white/80 lg:mt-5 lg:text-lg">{CHAPTERS[i].text}</p>
      </div>
    </motion.li>
  );
}

/** A gap in the email that turns into someone's own word. */
function Gap({ way, name, word }: { way: Way; name: string; word: string }) {
  const before = useTransform(way, [0.05, 0.075], [1, 0]);
  const after = useTransform(way, [0.07, 0.095], [0, 1]);
  return (
    <span className="relative inline-grid rounded bg-link/25 px-1 align-baseline">
      <motion.span style={{ opacity: before }} className="col-start-1 row-start-1">{`{${name}}`}</motion.span>
      <motion.span style={{ opacity: after }} className="col-start-1 row-start-1">{word}</motion.span>
    </span>
  );
}

const PAPER = 'rounded-2xl border border-white/10 bg-[#0d2230] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.7)]';

function Letter({ to, store, trade }: { to: string; store: string; trade: string }) {
  return (
    <>
      <p className="text-sm text-white/65">To {to.toLowerCase()}@{store.toLowerCase().replace(/[^a-z]/g, '')}.example</p>
      <p className="mt-1 text-lg font-semibold">A quick idea for {store}</p>
      <p className="mt-4 text-[0.9375rem] leading-relaxed text-white/85">Hi {to},</p>
      <p className="mt-3 text-[0.9375rem] leading-relaxed text-white/85">I build websites for {trade} owners and had an idea for yours. Could I send you a short example?</p>
      <p className="mt-3 text-[0.9375rem] text-white/85">Ada</p>
    </>
  );
}

/** One of the others' emails: waits behind Maya's, then leaves for the horizon. */
function Leaving({ way, to, store, trade, side, go }: { way: Way; to: string; store: string; trade: string; side: 1 | -1; go: number }) {
  const x = useTransform(way, [0.09, 0.17, go, go + 0.09], ['0%', `${side * 13}%`, `${side * 13}%`, `${side * 38}%`]);
  const y = useTransform(way, [0.09, 0.17, go, go + 0.09], [0, -26, -26, -250]);
  const rotate = useTransform(way, [0.09, 0.17, go, go + 0.09], [0, side * 6, side * 6, side * 16]);
  const scale = useTransform(way, [0.09, 0.17, go, go + 0.09], [0.96, 0.96, 0.96, 0.1]);
  const opacity = useTransform(way, [0.08, 0.1, go + 0.06, go + 0.09], [0, 1, 1, 0]);
  return (
    <motion.div style={{ x, y, rotate, scale, opacity }} className={cn(PAPER, 'absolute inset-x-0 top-[3.5rem] h-[16.5rem] p-5')}>
      <Letter to={to} store={store} trade={trade} />
    </motion.div>
  );
}

/** Maya's email: written, sent, then the first line of the conversation. */
function First({ way }: { way: Way }) {
  const height = useTransform(way, [0.36, 0.42], ['16.5rem', '5.5rem']);
  const y = useTransform(way, [0.36, 0.42], ['3.5rem', '0rem']);
  const letter = useTransform(way, [0.365, 0.385], [1, 0]);
  const line = useTransform(way, [0.378, 0.4], [0, 1]);
  const sent = useTransform(way, [0.32, 0.335], [0, 1]);
  const gone = useTransform(way, [0.81, 0.85], [1, 0]);
  const up = useTransform(way, [0.81, 0.85], [0, -40]);
  return (
    <motion.div style={{ opacity: gone, y: up }} className="absolute inset-x-0 top-0">
      <motion.div style={{ height, y }} className={cn(PAPER, 'relative overflow-hidden')}>
        <motion.div style={{ opacity: letter }} className="absolute inset-0 p-5">
          <p className="text-sm text-white/65">To maya@harborcafe.example</p>
          <p className="mt-1 text-lg font-semibold">A quick idea for <Gap way={way} name="store" word="Harbor Café" /></p>
          <p className="mt-4 text-[0.9375rem] leading-relaxed text-white/85">Hi <Gap way={way} name="name" word="Maya" />,</p>
          <p className="mt-3 text-[0.9375rem] leading-relaxed text-white/85">
            I build websites for <Gap way={way} name="niche" word="coffee shop" /> owners and had an idea for yours. Could I send you a short example?
          </p>
          <p className="mt-3 text-[0.9375rem] text-white/85">Ada</p>
          <motion.p style={{ opacity: sent }} className="absolute bottom-4 right-5 flex items-center gap-1.5 text-sm font-medium text-success"><Check className="h-4 w-4" /> Sent 9:12</motion.p>
        </motion.div>
        <motion.div style={{ opacity: line }} className="absolute inset-0 px-5 py-4"><Line who="You" when="Mon 9:12" text="A quick idea for Harbor Café" /></motion.div>
      </motion.div>
    </motion.div>
  );
}

function Line({ who, when, text, struck }: { who: string; when: string; text: string; struck?: boolean }) {
  return (
    <>
      <p className={cn('flex justify-between gap-3 text-sm text-white/65', struck && 'line-through')}><span>{who}</span><span className="tabular-nums">{when}</span></p>
      <p className="mt-1 truncate text-base">{text}</p>
    </>
  );
}

function FollowUp({ way }: { way: Way }) {
  const opacity = useTransform(way, [0.44, 0.49, 0.81, 0.85], [0, 1, 1, 0]);
  const y = useTransform(way, [0.44, 0.49, 0.81, 0.85], [70, 0, 0, -40]);
  return <motion.div style={{ opacity, y }} className={cn(PAPER, 'absolute inset-x-0 top-[6.25rem] h-[5.5rem] px-5 py-4')}><Line who="You, follow-up 1" when="Thu 9:40" text="Did you get a chance to look, Maya?" /></motion.div>;
}

/** Still waiting when Maya answers: it's crossed out and falls away. */
function Cancelled({ way }: { way: Way }) {
  const opacity = useTransform(way, [0.52, 0.56, 0.74, 0.79], [0, 1, 1, 0]);
  const y = useTransform(way, [0.52, 0.56, 0.62, 0.66, 0.74, 0.8], [70, 0, 0, 100, 100, 230]);
  const rotate = useTransform(way, [0.74, 0.8], [0, 9]);
  const waiting = useTransform(way, [0.665, 0.685], [1, 0]);
  const struck = useTransform(way, [0.665, 0.685], [0, 1]);
  return (
    <motion.div style={{ opacity, y, rotate }} className="absolute inset-x-0 top-[12.5rem] h-[5.5rem] rounded-2xl border border-dashed border-white/35 bg-[#081a26]">
      <motion.div style={{ opacity: waiting }} className="absolute inset-0 px-5 py-4"><Line who="You, follow-up 2" when="Tue 9:40" text="Waiting for Tuesday" /></motion.div>
      <motion.div style={{ opacity: struck }} className="absolute inset-0 px-5 py-4"><Line struck who="You, follow-up 2" when="Tue 9:40" text="Cancelled, because Maya replied" /></motion.div>
    </motion.div>
  );
}

/** The reply arrives in the conversation, then takes its place at the top of the inbox. */
function Reply({ way }: { way: Way }) {
  const opacity = useTransform(way, [0.62, 0.66], [0, 1]);
  const x = useTransform(way, [0.62, 0.67], ['45%', '0%']);
  const y = useTransform(way, [0.82, 0.88], ['12.5rem', '3.5rem']);
  return (
    <motion.div style={{ opacity, x, y }} className="absolute inset-x-0 top-0 z-10 h-[5.5rem] rounded-2xl bg-[#d9f5e6] px-5 py-4 text-[#062a1c] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.7)]">
      <p className="flex justify-between gap-3 text-sm font-medium text-[#1d5a40]"><span>Maya, Harbor Café</span><span className="tabular-nums">Thu 11:05</span></p>
      <p className="mt-1 truncate text-base font-semibold">Yes, tell me more. Are you free Friday?</p>
    </motion.div>
  );
}

const OTHERS = [
  { who: 'Omar, Atlas Gym', when: 'Thu 10:32', text: 'What would this cost for two gyms?' },
  { who: 'Iris, Blue Door Books', when: 'Tue 15:20', text: 'Not right now. Try me in March.' },
];
function Arrives({ way, i }: { way: Way; i: number }) {
  const from = 0.87 + i * 0.03;
  const opacity = useTransform(way, [from, from + 0.04], [0, 1]);
  const y = useTransform(way, [from, from + 0.04], [60, 0]);
  return <motion.div style={{ opacity, y, top: `${9.75 + i * 6.25}rem` }} className={cn(PAPER, 'absolute inset-x-0 h-[5.5rem] px-5 py-4')}><Line {...OTHERS[i]} /></motion.div>;
}

function InboxTitle({ way }: { way: Way }) {
  const opacity = useTransform(way, [0.85, 0.89], [0, 1]);
  return <motion.p style={{ opacity }} className="absolute inset-x-1 top-2 flex items-baseline justify-between text-xl font-semibold">Inbox <span className="text-sm font-normal text-white/75">3 replies</span></motion.p>;
}

function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia?.('(min-width: 1024px)').matches ?? false);
  useEffect(() => {
    const screen = window.matchMedia('(min-width: 1024px)');
    const look = () => setWide(screen.matches);
    screen.addEventListener('change', look);
    return () => screen.removeEventListener('change', look);
  }, []);
  return wide;
}

function Moving({ intro }: { intro: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: box, offset: ['start start', 'end end'] });
  const way = useSpring(scrollYProgress, { stiffness: 140, damping: 28, mass: 0.4 });
  const { scrollYProgress: coming } = useScroll({ target: box, offset: ['start end', 'start start'] });
  // On the first screen the email already rises from the mountains, in the middle; then it comes to its place.
  const wide = useWide();
  const y = useTransform(coming, [0, 1], [wide ? '-45vh' : '-50vh', '0vh']);
  const x = useTransform(coming, [0.25, 1], [wide ? '-20.5rem' : '0rem', '0rem']);
  const scale = useTransform(coming, [0, 1], [0.9, 1]);
  const rotateX = useTransform(coming, [0, 0.8], [32, 0]);
  const words = useTransform(coming, [0.55, 0.95], [0, 1]);
  return (
    <div ref={box} className="relative h-[620vh]">
      {intro}
      <div className="sticky top-0 h-[100svh]">
      <div className="mx-auto flex h-full max-w-6xl flex-col gap-4 px-4 pb-6 pt-20 sm:px-6 lg:grid lg:grid-cols-[1fr_28rem] lg:items-center lg:gap-20 lg:pb-0 lg:pt-16">
        <motion.ol style={{ opacity: words }} className="relative z-10 h-[12.5rem] shrink-0 sm:h-[10rem] lg:h-full">
          {CHAPTERS.map((c, i) => <Chapter key={c.title} way={way} i={i} />)}
        </motion.ol>
        <motion.div aria-hidden="true" style={{ x, y, scale }} className="relative mx-auto h-[24.5rem] w-full max-w-md origin-top max-lg:max-h-[calc(100svh-19rem)]">
          <motion.div style={{ rotateX, transformPerspective: 1200 }} className="relative h-full origin-top">
          <Leaving way={way} to="Iris" store="Blue Door Books" trade="bookshop" side={1} go={0.24} />
          <Leaving way={way} to="Omar" store="Atlas Gym" trade="gym" side={-1} go={0.29} />
          <Cancelled way={way} />
          <FollowUp way={way} />
          <First way={way} />
          <InboxTitle way={way} />
          <Arrives way={way} i={0} />
          <Arrives way={way} i={1} />
          <Reply way={way} />
          </motion.div>
        </motion.div>
      </div>
      </div>
    </div>
  );
}

/** One email from writing to reply, played by your scrolling. Without movement: the same five steps to read. */
export function Story() {
  const calm = useReducedMotion();
  if (!calm) return <Moving intro={<h2 className="sr-only">What happens to an email</h2>} />;
  return (
    <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:gap-20">
      <div>
        <h2 className="sr-only">What happens to an email</h2>
        <ol className="space-y-10">
          {CHAPTERS.map((c) => (
            <li key={c.title}>
              <h3 className="!text-2xl font-semibold tracking-tight">{c.title}</h3>
              <p className="mt-2 max-w-[46ch] text-base leading-relaxed text-white/80">{c.text}</p>
            </li>
          ))}
        </ol>
      </div>
      <div className="space-y-6 self-center">
        <div className={cn(PAPER, 'p-6')}><ThreadGraphic /></div>
        <InboxGraphic />
      </div>
    </div>
  );
}
