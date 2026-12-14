import {useCallback, useRef, useState, type CSSProperties, type FormEvent} from 'react';
import {bio, faces, nav, person, press} from './content';
import {FaceCanvas, type Mood} from './face/FaceCanvas';
import {useFitHeadline, usePointerFx, useTheme} from './hooks';

const DISC = '#2f4bf0';

/** Stagger helper for the entrance animation. */
const at = (delay: number) => ({'--d': `${delay}s`}) as CSSProperties;

function Header({dark, onToggle}: {dark: boolean; onToggle: () => void}) {
  return (
    <header
      style={at(0)}
      className="reveal relative z-40 flex items-center justify-between gap-4 px-[clamp(16px,2.4vw,36px)] pt-[clamp(14px,2.4vh,24px)]"
    >
      <a href="#" className="flex items-center gap-2.5 font-display text-[15px] font-bold tracking-[-0.01em]">
        <span className="relative size-8 overflow-hidden rounded-full bg-disc">
          <img src={faces.base.src} alt="" className="absolute top-[-2%] left-[-30%] w-[160%] max-w-none" />
        </span>
        {person.handle}
      </a>
      <nav aria-label="Main" className="flex items-center gap-1.5">
        {nav.map((l, i) => (
          <a
            key={l.href}
            href={l.href}
            className={`rounded-full px-3.5 py-2 text-ui font-semibold uppercase transition-colors ${
              i === 0 ? 'bg-ink text-page' : 'hover:bg-line'
            }`}
          >
            {l.label}
          </a>
        ))}
        <button
          type="button"
          onClick={onToggle}
          aria-pressed={dark}
          aria-label="Dark mode"
          className="ml-2 flex h-7 w-12 items-center rounded-full bg-sun p-1"
        >
          <span
            className={`size-5 rounded-full bg-ink transition-transform duration-300 ${dark ? 'translate-x-5' : ''}`}
          />
        </button>
      </nav>
    </header>
  );
}

function Subscribe() {
  const [done, setDone] = useState(false);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setDone(true);
  };
  return (
    <form onSubmit={submit} className="w-full max-w-[380px]">
      <label htmlFor="email" className="mb-2.5 block text-micro font-medium uppercase text-mute">
        Every other Sunday · one email
      </label>
      {done ? (
        <p className="flex h-11 items-center rounded-full bg-ink px-5 text-[14px] font-medium text-page">
          You’re in. He’s pulling a face about it.
        </p>
      ) : (
        <div className="flex h-11 gap-1.5">
          <input
            id="email"
            type="email"
            required
            placeholder="you@email.com"
            className="min-w-0 flex-1 rounded-full border border-line bg-field px-5 text-[14px] outline-none placeholder:text-mute focus:border-ink"
          />
          <button
            type="submit"
            className="rounded-full bg-disc px-5 text-ui font-semibold uppercase text-white transition-transform active:scale-95"
          >
            Subscribe →
          </button>
        </div>
      )}
    </form>
  );
}

function MoodMeter({mood}: {mood: Mood}) {
  const p = mood.patience;
  return (
    <div className="w-full max-w-[380px] space-y-3" aria-live="polite">
      <div className="flex items-baseline justify-between text-micro uppercase">
        <span className="text-mute">Current mood</span>
        <span className="font-display text-[15px] font-bold tracking-[-0.01em] normal-case">{faces[mood.face].mood}</span>
      </div>
      <div>
        <div className="mb-1.5 flex justify-between text-micro uppercase text-mute">
          <span>Patience</span>
          <span className="tabular-nums">{p}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-line">
          <div
            className="h-full rounded-full transition-[width] duration-150"
            style={{width: `${p}%`, background: `color-mix(in oklab, var(--disc) ${p}%, #e8412c)`}}
          />
        </div>
      </div>
      <div className="flex justify-between text-micro uppercase text-mute">
        <span>Faces pulled</span>
        <span className="tabular-nums">{mood.pulls}</span>
      </div>
    </div>
  );
}

/** Three doodles that sit behind the disc and drift at different depths. */
function Stickers() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      <svg
        viewBox="0 0 48 48"
        className="sticker absolute top-[13%] left-[-3%] w-[9%]"
        style={{'--k': -0.9, '--r': '-14deg', '--t': '7s'} as CSSProperties}
      >
        <path
          d="M24 3l5.6 14.2L45 18.3l-11.9 9.6 3.9 14.8L24 34.2 11 42.7l3.9-14.8L3 18.3l15.4-1.1z"
          fill="var(--sun)"
          stroke="var(--ink)"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      </svg>
      <svg
        viewBox="0 0 80 40"
        className="sticker absolute right-[-1%] bottom-[34%] w-[15%] md:right-[-7%]"
        style={{'--k': 1.2, '--r': '8deg', '--t': '8.5s'} as CSSProperties}
        fill="none"
      >
        <path
          d="M4 24c8-16 14-16 18 0s10 16 18 0 14-16 18 0 10 12 14 4"
          stroke="var(--disc)"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
      <svg
        viewBox="0 0 40 40"
        className="sticker absolute bottom-[12%] left-[2%] w-[7%]"
        style={{'--k': 0.6, '--r': '0deg', '--t': '6s'} as CSSProperties}
        fill="none"
      >
        <circle cx="20" cy="20" r="15" stroke="var(--ink)" strokeWidth="3" />
        <circle cx="20" cy="20" r="4.5" fill="var(--sun)" stroke="var(--ink)" strokeWidth="2.4" />
      </svg>
    </div>
  );
}

export default function App() {
  const [dark, toggle] = useTheme();
  const title = useFitHeadline<HTMLHeadingElement>();
  const main = usePointerFx<HTMLElement>();
  const stageRef = useRef<HTMLDivElement>(null);
  const [mood, setMood] = useState<Mood>({face: 'base', patience: 100, pulls: 0});
  const onMood = useCallback((m: Mood) => setMood(m), []);

  return (
    <div className="flex min-h-[100svh] flex-col bg-page text-ink">
      <div className="grain" aria-hidden />
      <Header dark={dark} onToggle={toggle} />

      <main
        ref={main}
        className="relative isolate flex flex-1 flex-col px-[clamp(16px,2.4vw,36px)] pt-[clamp(20px,5vh,56px)] text-center"
      >
        <div aria-hidden className="glow pointer-events-none fixed inset-0 -z-10" />

        <h1
          ref={title}
          style={at(0.05)}
          className="headline reveal relative z-0 inline-block self-center text-[21vw] md:whitespace-nowrap"
        >
          <span className="block md:inline">Hey, I’m </span>
          <span className="marker">{person.name}</span>
        </h1>

        <div className="relative grid flex-1 grid-cols-1 items-end gap-x-8 gap-y-8 text-left md:grid-cols-[1fr_auto_1fr]">
          <div ref={stageRef} className="stage relative mx-auto aspect-square w-[min(100%,580px)] md:order-2 md:w-[min(46vw,78svh)]">
            <Stickers />
            <p
              className={`hint absolute top-[22%] right-[1%] rotate-6 font-serif text-[clamp(17px,1.5vw,22px)] italic md:right-[-8%] ${
                mood.pulls ? 'translate-y-2 opacity-0' : ''
              }`}
            >
              pull my face
              <svg viewBox="0 0 60 40" className="ml-6 block h-8 w-12 -scale-x-100" fill="none" aria-hidden>
                <path d="M4 4c18 2 34 12 44 30" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
                <path d="M40 31l8 4 1-9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </p>
          </div>

          <div className="relative z-10 max-w-[380px] space-y-3 pb-[clamp(20px,5vh,48px)] text-lede md:order-1">
            {bio.map((b, i) => (
              <p
                key={i}
                style={at(0.45 + i * 0.12)}
                className={`reveal ${i === 0 ? 'font-display text-[1.25em] font-bold tracking-[-0.015em]' : 'text-mute'}`}
              >
                {b}
              </p>
            ))}
          </div>

          <div
            style={at(0.7)}
            className="reveal relative z-10 flex flex-col gap-7 pb-[clamp(20px,5vh,48px)] md:order-3 md:items-end"
          >
            <MoodMeter mood={mood} />
            <Subscribe />
          </div>
        </div>

        <FaceCanvas stageRef={stageRef} discColor={DISC} onMood={onMood} />
      </main>

      <footer style={at(0.9)} className="reveal relative z-10 border-t border-line py-5 pl-[clamp(16px,2.4vw,36px)]">
        <div className="flex items-center gap-8">
          <span className="shrink-0 text-micro font-medium uppercase text-mute">As seen in</span>
          <div className="marquee min-w-0 flex-1 overflow-hidden">
            <ul className="marquee-track flex w-max items-center text-mute">
              {[...press, ...press].map((p, i) => (
                <li key={i} aria-hidden={i >= press.length} className={`pr-16 text-wordmark whitespace-nowrap ${p.font}`}>
                  {p.name}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}
