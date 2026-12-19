'use client';
/**
 * Plays PowerPoint effects on a drawn slide (see pptx-view.ts): slide transitions and the click-by-click
 * entrance, emphasis, exit and motion-path animations, with the browser's own animation engine.
 */
import type { Effect, Step, Transition } from './pptx-view';

type KF = Keyframe[];
const target = (root: HTMLElement, e: Effect): HTMLElement | null => {
  const el = root.querySelector<HTMLElement>(`[data-spid="${CSS.escape(e.spid)}"]`);
  if (!el) return null;
  return e.p != null ? el.querySelector<HTMLElement>(`[data-p="${e.p}"]`) ?? el : el;
};

/** Before the first click: whatever comes in with an entrance effect is hidden. */
export function prepare(root: HTMLElement, steps: Step[]) {
  const seen = new Set<string>();
  for (const s of steps) for (const e of s.effects) {
    const key = `${e.spid}/${e.p ?? ''}`; if (seen.has(key)) continue; seen.add(key);
    const el = target(root, e); if (el && e.cls === 'entr') el.style.visibility = 'hidden';
  }
}

// subtype → where the shape comes from (1 top, 2 right, 4 bottom, 8 left, combinations for corners)
function flyFrom(root: HTMLElement, el: HTMLElement, sub: number) {
  const s = root.getBoundingClientRect(), r = el.getBoundingClientRect(); let x = 0, y = 0;
  if (sub & 1) y = s.top - r.bottom; if (sub & 4) y = s.bottom - r.top;
  if (sub & 8) x = s.left - r.right; if (sub & 2) x = s.right - r.left;
  if (!x && !y) y = s.bottom - r.top;
  return `${x}px ${y}px`;
}
function wipe(sub: number) { // the side the shape is revealed from
  return sub === 1 ? 'inset(0 0 100% 0)' : sub === 2 ? 'inset(0 0 0 100%)' : sub === 8 ? 'inset(0 100% 0 0)' : 'inset(100% 0 0 0)';
}
/** Keyframes that bring a shape in (an exit uses them backwards). */
function entrance(root: HTMLElement, el: HTMLElement, e: Effect): { kf: KF; easing?: string } {
  const f = e.filter ?? '';
  switch (e.preset) {
    case 1: return { kf: [{ opacity: 0 }, { opacity: 1, offset: 0.001 }, { opacity: 1 }] }; // appear
    case 2: return { kf: [{ translate: flyFrom(root, el, e.sub) }, { translate: '0 0', scale: '1', rotate: '0deg' }], easing: 'cubic-bezier(.2,.7,.3,1)' }; // fly in
    case 3: case 18: case 22: return { kf: [{ clipPath: wipe(e.sub || 8) }, { clipPath: 'inset(0 0 0 0)' }] }; // blinds / strips / wipe
    case 4: return { kf: [{ clipPath: 'inset(50% 50% 50% 50%)' }, { clipPath: 'inset(0 0 0 0)' }] }; // box
    case 6: return { kf: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }] }; // circle
    case 8: return { kf: [{ clipPath: 'polygon(50% 50%,50% 50%,50% 50%,50% 50%)' }, { clipPath: 'polygon(50% -50%,150% 50%,50% 150%,-50% 50%)' }] }; // diamond
    case 12: return { kf: [{ translate: '0 30%', clipPath: wipe(e.sub || 4), opacity: 0 }, { translate: '0 0', scale: '1', rotate: '0deg', clipPath: 'inset(0 0 0 0)', opacity: 1 }] }; // peek in
    case 16: return { kf: [{ clipPath: e.sub === 26 || e.sub === 42 ? 'inset(50% 0 50% 0)' : 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }] }; // split
    case 21: return { kf: [{ opacity: 0, rotate: '-90deg', scale: '.6' }, { opacity: 1, translate: '0 0', scale: '1', rotate: '0deg' }] }; // wheel
    case 23: case 53: case 55: return { kf: [{ opacity: 0, scale: '.3' }, { opacity: 1, translate: '0 0', scale: '1', rotate: '0deg' }], easing: 'cubic-bezier(.2,.7,.3,1)' }; // zoom, grow
    case 26: return { kf: [{ opacity: 0, translate: '0 -60%' }, { opacity: 1, translate: '0 0', offset: 0.5 }, { translate: '0 -12%', offset: 0.7 }, { translate: '0 0', scale: '1', rotate: '0deg', offset: 0.85 }, { translate: '0 -4%', offset: 0.93 }, { translate: '0 0', scale: '1', rotate: '0deg' }] }; // bounce
    case 31: case 49: return { kf: [{ opacity: 0, rotate: '-360deg', scale: '.3' }, { opacity: 1, translate: '0 0', scale: '1', rotate: '0deg' }] }; // spinner, swivel
    case 37: case 42: return { kf: [{ opacity: 0, translate: '0 40%' }, { opacity: 1, translate: '0 0', scale: '1', rotate: '0deg' }], easing: 'ease-out' }; // rise up, ascend
    case 47: return { kf: [{ opacity: 0, translate: '0 -40%' }, { opacity: 1, translate: '0 0', scale: '1', rotate: '0deg' }], easing: 'ease-out' }; // descend
  }
  if (f.startsWith('wipe')) return { kf: [{ clipPath: /up/.test(f) ? wipe(4) : /down/.test(f) ? wipe(1) : /left/.test(f) ? wipe(2) : wipe(8) }, { clipPath: 'inset(0 0 0 0)' }] };
  if (f.startsWith('circle')) return { kf: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }] };
  return { kf: [{ opacity: 0 }, { opacity: 1 }] }; // fade and anything else
}
function emphasis(e: Effect): { kf: KF; keep?: boolean } {
  if (e.preset === 6) { const s = e.scale ?? 1.5; return { kf: [{ translate: '0 0', scale: '1', rotate: '0deg' }, { scale: `${s}` }], keep: true }; } // grow / shrink
  if (e.preset === 8) return { kf: [{ translate: '0 0', scale: '1', rotate: '0deg' }, { rotate: `${e.rot ?? 360}deg` }], keep: true }; // spin
  if (e.preset === 9) return { kf: [{ opacity: 1 }, { opacity: 0.5 }], keep: true }; // transparency
  if (e.preset === 32) return { kf: [{ translate: '0 0', scale: '1', rotate: '0deg' }, { rotate: '6deg' }, { rotate: '-6deg' }, { rotate: '6deg' }, { translate: '0 0', scale: '1', rotate: '0deg' }] }; // teeter
  if (e.preset === 35 || e.preset === 27) return { kf: [{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }] }; // blink / flicker
  return { kf: [{ translate: '0 0', scale: '1', rotate: '0deg' }, { scale: '1.1' }, { translate: '0 0', scale: '1', rotate: '0deg' }] }; // pulse and colour changes
}
function motion(root: HTMLElement, e: Effect): KF {
  const s = root.getBoundingClientRect(); const n = (e.path ?? '').match(/-?\d*\.?\d+(e-?\d+)?/gi)?.map(Number) ?? [];
  const pts: KF = [];
  for (let i = 0; i + 1 < n.length; i += 2) pts.push({ translate: `${n[i] * s.width}px ${n[i + 1] * s.height}px` });
  return pts.length > 1 ? pts : [{ translate: '0 0', scale: '1', rotate: '0deg' }, { translate: '0 0', scale: '1', rotate: '0deg' }];
}

/** Plays one step; returns its animations (finish() them to jump to the end). */
export function playStep(root: HTMLElement, step: Step): Animation[] {
  const out: Animation[] = [];
  for (const e of step.effects) {
    const el = target(root, e); if (!el) continue;
    const opt: KeyframeAnimationOptions = { duration: e.dur, delay: e.start, fill: 'both', easing: 'ease-in-out' };
    let a: Animation;
    if (e.cls === 'entr') { const { kf, easing } = entrance(root, el, e); el.style.visibility = 'visible'; a = el.animate(kf, { ...opt, easing: easing ?? 'ease-out' }); }
    else if (e.cls === 'exit') {
      const { kf } = entrance(root, el, e); a = el.animate([...kf].reverse(), opt);
      a.finished.then(() => { el.style.visibility = 'hidden'; }).catch(() => {});
    } else if (e.cls === 'emph') { const { kf, keep } = emphasis(e); a = el.animate(kf, { ...opt, fill: keep ? 'forwards' : 'none' }); }
    else a = el.animate(motion(root, e), { ...opt, fill: 'forwards' });
    out.push(a);
  }
  return out;
}

/** The slide transition, played on the slide that comes in. */
export function transitionIn(el: HTMLElement, t: Transition | null): Animation | null {
  if (!t) return null;
  const d = t.dir; const from = d === 'r' ? '-100%,0' : d === 'u' ? '0,100%' : d === 'd' ? '0,-100%' : '100%,0'; // "l" = moves left, comes from the right
  let kf: KF;
  switch (t.type) {
    case 'push': case 'cover': case 'pull': case 'conveyor': case 'pan': case 'gallery':
      kf = [{ transform: `translate(${from})` }, { transform: 'none' }]; break;
    case 'wipe': case 'wheel': case 'randomBar': case 'blinds': case 'checker': case 'comb': case 'strips':
      kf = [{ clipPath: d === 'l' ? 'inset(0 0 0 100%)' : d === 'u' ? 'inset(100% 0 0 0)' : d === 'd' ? 'inset(0 0 100% 0)' : 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }]; break;
    case 'split': kf = [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0 0 0)' }]; break;
    case 'circle': case 'shape': case 'reveal': kf = [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }]; break;
    case 'zoom': case 'warp': case 'vortex': case 'ripple': case 'flythrough': kf = [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }]; break;
    case 'flip': case 'cube': case 'doors': case 'window': case 'switch': case 'ferris': case 'prism': case 'rotate':
      kf = [{ opacity: 0, transform: 'perspective(1200px) rotateY(70deg)' }, { opacity: 1, transform: 'none' }]; break;
    case 'cut': return null;
    default: kf = [{ opacity: 0 }, { opacity: 1 }]; // fade, dissolve and the rest
  }
  return el.animate(kf, { duration: t.dur, easing: 'ease-out' });
}
