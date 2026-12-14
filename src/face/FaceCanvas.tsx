import {useEffect, useRef, useState, type RefObject} from 'react';
import {faces, releaseFaces, rig, type FaceKey} from '../content';
import {FaceEngine} from './engine';

export type Mood = {face: FaceKey; patience: number; pulls: number};

type Props = {
  stageRef: RefObject<HTMLDivElement | null>;
  discColor: string;
  onMood: (m: Mood) => void;
};

/** Neutral time after a release before he goes back to just watching the cursor. */
const HOLD_MS = 5000;
/** Faces he pulls when nobody has touched the page for a while. */
const BORED: FaceKey[] = ['x_whistle', 'x_smug', 'x_skeptic'];

function load(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/** Which face a grab pulls, by where it lands. */
function grabFace(u: number, v: number): FaceKey {
  const side = Math.abs(u - 0.5);
  if (v < rig.hairLine || (side > rig.sides && v < 0.6)) return 'g_ouch';
  if (side > 0.07 && v > 0.44 && v < 0.66) return 'g_squish';
  return 'g_grimace';
}

/**
 * Full-hero canvas plus a hit layer over the stage. The canvas never takes
 * pointer events, so the stretched face can spill over the copy without
 * blocking it; grabs only start on opaque pixels of the cut-out.
 *
 * Input is written so a grab can never be stranded: only the primary button
 * starts one, and any way a press can end (up, cancel, lost capture, context
 * menu, blur, tab switch, a mouse that reports no buttons down) releases it.
 */
export function FaceCanvas({stageRef, discColor, onMood}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hitRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLDivElement>(null);
  const onMoodRef = useRef(onMood);
  onMoodRef.current = onMood;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const wrap = wrapRef.current!;
    const hit = hitRef.current!;
    const ring = ringRef.current!;
    // The canvas is created here (not in JSX) so losing its context on cleanup can never poison a re-mount.
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
    wrap.appendChild(canvas);

    let engine: FaceEngine | null = null;
    let disposed = false;
    const cleanups: (() => void)[] = [];
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const stage = {x: 0, y: 0, size: 1};
    const layout = () => {
      const s = stageRef.current;
      if (!s) return;
      const c = wrap.getBoundingClientRect();
      const r = s.getBoundingClientRect();
      Object.assign(stage, {x: r.left - c.left, y: r.top - c.top, size: r.width});
      Object.assign(hit.style, {
        left: `${stage.x}px`,
        top: `${stage.y}px`,
        width: `${stage.size}px`,
        height: `${stage.size}px`,
      });
      engine?.resize(c.width, c.height, Math.min(window.devicePixelRatio || 1, 2));
      engine?.setStage(stage);
    };

    (async () => {
      const keys = Object.keys(faces) as FaceKey[];
      const loaded = await Promise.all(keys.map((k) => load(faces[k].src)));
      if (disposed) return;
      const base = loaded[0];
      if (!base) return setFailed(true);
      // Expressions that fail to load fall back to the base face.
      const images = new Map<string, HTMLImageElement>();
      const available = new Set<FaceKey>();
      keys.forEach((k, i) => {
        images.set(k, loaded[i] ?? base);
        if (loaded[i]) available.add(k);
      });

      try {
        engine = new FaceEngine(canvas, images, 'base', discColor);
      } catch {
        return setFailed(true);
      }
      const e = engine;
      e.setMotion(!reduced);
      layout();
      e.start();
      e.warm();
      if (!reduced) e.intro();

      const onContextLost = (ev: Event) => {
        ev.preventDefault();
        setFailed(true);
      };
      canvas.addEventListener('webglcontextlost', onContextLost);

      // --- director -------------------------------------------------------
      let face: FaceKey = 'base';
      let mode: 'neutral' | 'held' | 'after' = 'neutral';
      let afterAt = 0;
      let lastActive = performance.now();
      let pulls = 0;
      let lastRelease: FaceKey | null = null;
      let cursor: {x: number; y: number} | null = null;
      const downs = new Map<number, {t: number; x: number; y: number; moved: number; u: number; v: number}>();
      let reported = '';
      const timers: number[] = [];

      const report = () => {
        const m = {face, patience: Math.round((1 - e.flush) * 100), pulls};
        const key = `${m.face}|${m.patience}|${m.pulls}`;
        if (key !== reported) {
          reported = key;
          onMoodRef.current(m);
        }
      };
      // A missing grab face borrows the grimace; anything else falls back to base.
      const resolve = (k: FaceKey): FaceKey =>
        available.has(k) ? k : k.startsWith('g_') && available.has('g_grimace') ? 'g_grimace' : 'base';
      const show = (k: FaceKey) => {
        k = resolve(k);
        face = k;
        e.setFace(k);
        report();
      };
      const touch = () => {
        lastActive = performance.now();
      };

      // Idle: the eyes follow the cursor in four directions; hovering the nose makes him cross-eyed.
      const neutralFace = (): FaceKey => {
        if (!cursor) return 'base';
        const p = e.pick(cursor.x, cursor.y);
        if (p && Math.hypot(p.u - rig.nose.x, p.v - rig.nose.y) < rig.nose.r * 1.4) return 'x_cross';
        const dx = (cursor.x - (stage.x + stage.size * 0.5)) / stage.size;
        const dy = (cursor.y - (stage.y + stage.size * 0.48)) / stage.size;
        if (Math.abs(dx) < 0.16 && Math.abs(dy) < 0.16) return 'base';
        if (Math.abs(dx) >= Math.abs(dy) * 1.15) return dx < 0 ? 'l_left' : 'l_right';
        return dy < 0 ? 'l_up' : 'l_down';
      };

      const local = (ev: PointerEvent) => {
        const c = wrap.getBoundingClientRect();
        return {x: ev.clientX - c.left, y: ev.clientY - c.top};
      };

      const setRing = (ev: PointerEvent, over: boolean) => {
        if (ev.pointerType !== 'mouse') return;
        ring.style.transform = `translate3d(${ev.clientX}px, ${ev.clientY}px, 0)`;
        const on = over || e.held;
        ring.dataset.on = on ? '1' : '';
        ring.dataset.held = e.held ? '1' : '';
        hit.style.cursor = on ? 'none' : '';
      };

      const lockSelection = (on: boolean) => {
        document.documentElement.style.userSelect = on ? 'none' : '';
        document.documentElement.style.setProperty('-webkit-user-select', on ? 'none' : '');
      };

      /** Ends a press, whatever ended it. Safe to call twice or for a pointer we never saw. */
      const finish = (id: number, cancelled = false) => {
        e.release(id); // even if the director lost track, the engine slot must go
        const d = downs.get(id);
        if (!d) return;
        downs.delete(id);
        try {
          hit.releasePointerCapture(id);
        } catch {
          /* already released */
        }
        if (downs.size) return;
        lockSelection(false);
        const tap = !cancelled && performance.now() - d.t < 240 && d.moved < 8;
        if (tap) {
          e.poke(d.u, d.v);
          show('x_shock');
        } else if (!cancelled || d.moved >= 8) {
          pulls += 1;
          let next: FaceKey;
          if (e.flush > 0.8) next = 'x_dizzy';
          else {
            const pool = releaseFaces.filter((k) => k !== lastRelease && available.has(k));
            next = pool.length ? pool[Math.floor(Math.random() * pool.length)] : 'base';
          }
          lastRelease = next;
          show(next);
        }
        mode = 'after';
        afterAt = performance.now();
        touch();
      };
      const finishAll = (cancelled = true) => {
        for (const id of [...downs.keys()]) finish(id, cancelled);
        e.releaseAll();
      };

      const onDown = (ev: PointerEvent) => {
        // Only a plain primary press pulls: no right/middle button, no Ctrl+click (macOS context menu).
        if (ev.pointerType === 'mouse' && (ev.button !== 0 || ev.ctrlKey)) return;
        if (downs.has(ev.pointerId)) finish(ev.pointerId, true); // a previous press never ended
        layout();
        const p = local(ev);
        const at = e.pick(p.x, p.y);
        if (!at) return;
        ev.preventDefault();
        try {
          hit.setPointerCapture(ev.pointerId);
        } catch {
          /* synthetic or already-gone pointer: the window listeners still cover us */
        }
        if (!e.grab(ev.pointerId, at.u, at.v, p.x, p.y)) return;
        downs.set(ev.pointerId, {t: performance.now(), x: p.x, y: p.y, moved: 0, u: at.u, v: at.v});
        if (downs.size === 1) show(grabFace(at.u, at.v));
        lockSelection(true);
        mode = 'held';
        touch();
        setRing(ev, true);
      };

      const onMove = (ev: PointerEvent) => {
        const p = local(ev);
        const d = downs.get(ev.pointerId);
        if (d) {
          // A mouse that says no button is down means we missed the release: end the grab now.
          if (ev.pointerType === 'mouse' && ev.buttons === 0) return finish(ev.pointerId, true);
          d.moved = Math.max(d.moved, Math.hypot(p.x - d.x, p.y - d.y));
          e.drag(ev.pointerId, p.x, p.y);
          touch();
        }
        setRing(ev, !!e.pick(p.x, p.y));
      };

      const onUp = (ev: PointerEvent) => {
        finish(ev.pointerId, ev.type === 'pointercancel');
        setRing(ev, !!e.pick(local(ev).x, local(ev).y));
      };

      // Touch: block the page scroll only when the finger lands on the face.
      const onTouchStart = (ev: TouchEvent) => {
        const c = wrap.getBoundingClientRect();
        const t = ev.touches[0];
        if (t && e.pick(t.clientX - c.left, t.clientY - c.top)) ev.preventDefault();
      };

      const onWindowMove = (ev: PointerEvent) => {
        // Watchdog for a release that happened outside the page.
        if (downs.size && ev.pointerType === 'mouse' && ev.buttons === 0) finishAll();
        if (ev.pointerType !== 'mouse') return;
        cursor = local(ev);
        touch();
        if (mode === 'neutral') {
          const n = neutralFace();
          if (n !== face) show(n);
        }
      };
      const onLeave = () => {
        ring.dataset.on = '';
      };
      const onContextMenu = (ev: Event) => ev.preventDefault();
      const stop = (ev: Event) => ev.preventDefault();
      const onVisibility = () => document.visibilityState !== 'visible' && finishAll();
      const onBlur = () => finishAll();
      const onLostCapture = (ev: PointerEvent) => finish(ev.pointerId, true);

      // Keyboard: Enter / Space pokes him.
      const onKey = (ev: KeyboardEvent) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        e.poke(rig.nose.x, rig.nose.y + 0.04);
        show('x_shock');
        mode = 'after';
        afterAt = performance.now();
        touch();
      };

      hit.addEventListener('pointerdown', onDown);
      hit.addEventListener('pointermove', onMove);
      hit.addEventListener('pointerup', onUp);
      hit.addEventListener('pointercancel', onUp);
      hit.addEventListener('lostpointercapture', onLostCapture);
      hit.addEventListener('pointerleave', onLeave);
      hit.addEventListener('contextmenu', onContextMenu);
      hit.addEventListener('dragstart', stop);
      hit.addEventListener('selectstart', stop);
      hit.addEventListener('keydown', onKey);
      hit.addEventListener('touchstart', onTouchStart, {passive: false});
      window.addEventListener('pointermove', onWindowMove, {passive: true});
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      window.addEventListener('blur', onBlur);
      document.addEventListener('visibilitychange', onVisibility);

      // Housekeeping: report mood, return to neutral, and heal any state the events missed.
      let tick = 0;
      timers.push(
        window.setInterval(() => {
          tick += 1;
          if (e.held && downs.size === 0) e.releaseAll(); // engine thinks someone is holding; nobody is
          if (mode === 'after' && !e.held && performance.now() - afterAt > HOLD_MS) {
            mode = 'neutral';
            show(neutralFace());
          }
          if (tick % 2 === 0) {
            // the stage can move without resizing (fonts, headline refit): keep it in step
            const s = stageRef.current;
            if (s) {
              const r = s.getBoundingClientRect();
              const c = wrap.getBoundingClientRect();
              if (Math.abs(r.left - c.left - stage.x) > 0.5 || Math.abs(r.top - c.top - stage.y) > 0.5) layout();
            }
          }
          report();
        }, 120),
      );

      // Life: blinks, and now and then he gets bored and pulls a face on his own.
      if (!reduced) {
        const blink = () => {
          if (mode !== 'neutral' || e.held || document.visibilityState !== 'visible') return;
          e.setFace(resolve('x_blink'), true);
          timers.push(window.setTimeout(() => e.setFace(face, true), 130));
        };
        const loopBlink = () => {
          timers.push(
            window.setTimeout(() => {
              blink();
              loopBlink();
            }, 2200 + Math.random() * 3800),
          );
        };
        // Bored: after a stretch of nothing he pulls a face, then waits a while before doing it again.
        let boredAt = 0;
        const watchBored = () => {
          timers.push(
            window.setTimeout(() => {
              const now = performance.now();
              if (mode === 'neutral' && !e.held && document.visibilityState === 'visible' && now - lastActive > 12000 && now - boredAt > 9000) {
                boredAt = now;
                show(BORED[Math.floor(Math.random() * BORED.length)]);
                timers.push(
                  window.setTimeout(() => {
                    if (mode === 'neutral' && !e.held) show(neutralFace());
                  }, 1900),
                );
              }
              watchBored();
            }, 1000),
          );
        };
        loopBlink();
        watchBored();
      }

      // Only run the loop while the hero is on screen.
      const io = new IntersectionObserver(([entry]) => (entry.isIntersecting ? e.start() : e.stop()));
      io.observe(wrap);

      if (import.meta.env.DEV) (window as unknown as {__face: unknown}).__face = {engine: e, downs, stage};

      cleanups.push(() => {
        hit.removeEventListener('pointerdown', onDown);
        hit.removeEventListener('pointermove', onMove);
        hit.removeEventListener('pointerup', onUp);
        hit.removeEventListener('pointercancel', onUp);
        hit.removeEventListener('lostpointercapture', onLostCapture);
        hit.removeEventListener('pointerleave', onLeave);
        hit.removeEventListener('contextmenu', onContextMenu);
        hit.removeEventListener('dragstart', stop);
        hit.removeEventListener('selectstart', stop);
        hit.removeEventListener('keydown', onKey);
        hit.removeEventListener('touchstart', onTouchStart);
        window.removeEventListener('pointermove', onWindowMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        window.removeEventListener('blur', onBlur);
        document.removeEventListener('visibilitychange', onVisibility);
        canvas.removeEventListener('webglcontextlost', onContextLost);
        timers.forEach((t) => {
          window.clearTimeout(t);
          window.clearInterval(t);
        });
        lockSelection(false);
        io.disconnect();
        e.destroy();
      });
    })();

    const ro = new ResizeObserver(layout);
    ro.observe(wrap);
    if (stageRef.current) ro.observe(stageRef.current);
    document.fonts?.ready.then(layout);
    window.addEventListener('resize', layout);

    return () => {
      disposed = true;
      ro.disconnect();
      window.removeEventListener('resize', layout);
      cleanups.forEach((f) => f());
      canvas.remove();
    };
  }, [stageRef, discColor]);

  return (
    <>
      <div ref={wrapRef} aria-hidden className="pointer-events-none absolute inset-0 z-20" />
      <div
        ref={hitRef}
        role="button"
        tabIndex={0}
        aria-label="Raamiz. Drag his face to stretch it, tap to poke it. Press Enter to poke."
        className="group absolute z-30 touch-manipulation select-none outline-none [-webkit-user-drag:none]"
      >
        {/* focus ring, drawn on the disc so the hit area itself stays a full square (the hair breaks out of the disc) */}
        <span
          aria-hidden
          className="pointer-events-none absolute rounded-full opacity-0 ring-4 ring-sun transition-opacity group-focus-visible:opacity-100"
          style={{
            left: `${(rig.disc.x - rig.disc.r) * 100}%`,
            top: `${(rig.disc.y - rig.disc.r) * 100}%`,
            width: `${rig.disc.r * 200}%`,
            height: `${rig.disc.r * 200}%`,
          }}
        />
        {failed && (
          <>
            <div
              className="absolute rounded-full bg-disc"
              style={{
                left: `${(rig.disc.x - rig.disc.r) * 100}%`,
                top: `${(rig.disc.y - rig.disc.r) * 100}%`,
                width: `${rig.disc.r * 200}%`,
                height: `${rig.disc.r * 200}%`,
              }}
            />
            <img src={faces.base.src} alt="" draggable={false} className="absolute inset-0 h-full w-full" />
          </>
        )}
      </div>
      <div ref={ringRef} aria-hidden className="grab-ring" />
    </>
  );
}
