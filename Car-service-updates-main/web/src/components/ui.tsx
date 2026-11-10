import type { ButtonHTMLAttributes, CSSProperties, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog } from '@base-ui/react/dialog';
import { Link } from 'react-router-dom';
import { ChevronRight, Loader2, X } from './icons';
import { pressFeedback } from '../lib/haptics';
import { prefersReducedMotion, project, readTranslateY, rubberband, spring } from '../lib/motion';

export function Spinner({ size = 18, className = '' }: { size?: number; className?: string }) {
  return <Loader2 size={size} className={`animate-spin ${className}`} />;
}

/** The colour deck. A hue always does a job: a zone's identity, or a state. */
export type Hue = 'teal' | 'blue' | 'amber' | 'emerald' | 'rose';
export type JobState = 'sent' | 'queued' | 'failed' | 'delivered' | 'none';

const STATE_HUE: Record<JobState, Hue> = {
  sent: 'teal',
  delivered: 'emerald',
  queued: 'amber',
  failed: 'rose',
  none: 'teal',
};

export const STATE_LABEL: Record<JobState, string> = {
  sent: 'Sent',
  delivered: 'Delivered',
  queued: 'Queued',
  failed: 'Failed',
  none: 'No message',
};

/** State is never a bare dot: it is a chip in the state's own colour. */
export function StatusChip({
  state,
  label,
  solid = true,
}: {
  state: JobState;
  label?: string;
  solid?: boolean;
}) {
  if (state === 'none' && !label) return null;
  return (
    <span className={`chip ${solid ? 'chip-solid' : ''}`} data-hue={STATE_HUE[state]}>
      {label ?? STATE_LABEL[state]}
    </span>
  );
}

/** A half-width zone: the numbers that lead the page. */
export function StatTile({
  hue,
  title,
  value,
  note,
  to,
}: {
  hue: Hue;
  title: string;
  value: ReactNode;
  note?: string;
  to?: string;
}) {
  const body = (
    <>
      <p className="mt-2.5 text-[34px] font-extrabold leading-none tracking-[-0.03em] text-[#0b1220] tabular-nums">
        {value}
      </p>
      {note ? <p className="mt-1.5 font-mono text-[11px] text-[#4a5468]">{note}</p> : null}
    </>
  );

  if (!to) {
    return (
      <div className="zone" data-hue={hue}>
        <ZoneHead title={title} />
        <div className="px-2 pb-1.5">{body}</div>
      </div>
    );
  }

  return (
    <Link className="zone group block active:scale-[0.99]" data-hue={hue} to={to}>
      <ZoneHead title={title} />
      <div className="px-2 pb-1.5">{body}</div>
    </Link>
  );
}

/** The header every zone shares: swatch, number, title, and optional meta. */
export function ZoneHead({ title, meta, aside }: { title: string; meta?: string; aside?: ReactNode }) {
  return (
    <div className="zone-head">
      <div className="flex min-w-0 items-center gap-2">
        <span className="zone-swatch" aria-hidden />
        <span className="zone-index" aria-hidden />
        <h2 className="zone-title truncate">{title}</h2>
      </div>
      {aside ?? (meta ? <span className="zone-meta">{meta}</span> : null)}
    </div>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className = '',
  children,
  disabled,
  onPointerDown,
  ...rest
}: ButtonProps) {
  return (
    <button
      className={`btn btn-${variant} btn-${size} ${className}`}
      disabled={disabled || loading}
      onPointerDown={(event) => {
        // The press is felt on touch-down, on the controls that commit something.
        if (variant === 'primary' || variant === 'danger') pressFeedback();
        onPointerDown?.(event);
      }}
      {...rest}
    >
      {loading ? <Spinner size={16} /> : null}
      {children}
    </button>
  );
}

/**
 * The primary action shape: label on the left, and the trailing glyph nested
 * in its own circular island so the button reads as one machined object.
 */
export function CTA({
  label,
  hint,
  island,
  tone = 'dark',
  loading = false,
  className = '',
  children,
  disabled,
  onPointerDown,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  hint?: string;
  island: ReactNode;
  tone?: 'dark' | 'light' | 'teal';
  loading?: boolean;
}) {
  // The primary action is the strongest contrast on the screen: ink, or the zone's
  // deepest hue. There is no dark surface — only this one dark object.
  const tones = {
    dark: 'bg-[#0b1220] text-white shadow-[0_16px_30px_-18px_rgba(11,18,32,0.75)]',
    light: 'bg-white text-[#0b1220] shadow-[0_14px_28px_-22px_rgba(11,18,32,0.45)]',
    teal: 'bg-[var(--hue)] text-white shadow-[0_16px_30px_-18px_rgba(11,18,32,0.5)]',
  } as const;
  const islands = {
    dark: 'bg-white text-[#0b1220]',
    light: 'bg-[#0b1220] text-white',
    teal: 'bg-white text-[var(--hue)]',
  } as const;

  return (
    <button
      className={`cta ${tones[tone]} ${className}`}
      disabled={disabled || loading}
      onPointerDown={(event) => {
        pressFeedback();
        onPointerDown?.(event);
      }}
      {...rest}
    >
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate">{label}</span>
        {hint ? <span className="mt-0.5 block truncate text-[12px] font-semibold opacity-65">{hint}</span> : null}
      </span>
      <span className="cta-island">{loading ? <Spinner size={18} /> : island}</span>
      {children}
    </button>
  );
}

/** Fade-up entry: heavy, blurred, and staggered — never a static paint-in. */
export function Reveal({
  children,
  delay = 0,
  className = '',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setShown(true);
            observer.disconnect();
          }
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.04 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal ${shown ? 'reveal-in' : ''} ${className}`}
      style={{ '--reveal-delay': `${delay}ms` } as CSSProperties}
    >
      {children}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  className = '',
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}) {
  return (
    <div className={`block ${className}`}>
      {htmlFor ? (
        <label className="label" htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <span className="label">{label}</span>
      )}
      {children}
      {hint ? <span className="mt-1.5 block text-[12px] leading-relaxed text-[#4a5468]">{hint}</span> : null}
    </div>
  );
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`card ${className}`}>{children}</div>;
}

/**
 * The list shape used across the app: a carved tray holding one white core,
 * rows split by hairlines.
 */
export function Panel({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`panel hairline ${className}`}>{children}</div>;
}

/**
 * A zone: one section of the page, in its own hue. The tinted band is the
 * section's identity; the white panel inside it carries the content. Two
 * adjacent zones never share a hue, which is what makes the page legible at a
 * glance.
 */
export function Section({
  title,
  meta,
  aside,
  hue = 'teal',
  className = '',
  children,
}: {
  title: string;
  meta?: string;
  aside?: ReactNode;
  hue?: Hue;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`zone ${className}`} data-hue={hue}>
      <ZoneHead title={title} meta={meta} aside={aside} />
      <div className="panel hairline rows-in">{children}</div>
    </section>
  );
}

/** The trailing disc on a tappable row: "this one opens", in the zone's hue. */
export function RowArrow({ className = '' }: { className?: string }) {
  return (
    <span className={`row-arrow ${className}`}>
      <ChevronRight size={16} />
    </span>
  );
}

/** A row-shaped placeholder — the real row drops into the same geometry. */
export function SkeletonRows({
  count = 4,
  withThumb = true,
  label = 'Loading',
}: {
  count?: number;
  withThumb?: boolean;
  label?: string;
}) {
  return (
    <>
      {Array.from({ length: count }).map((_, index) => (
        // Decorative: the row is geometry, not content, so it is not read out.
        <div key={index} aria-hidden="true" className="flex items-center gap-3.5 px-4 py-3.5">
          {withThumb ? <span className="skeleton h-14 w-14 shrink-0 rounded-[1.1rem]" /> : null}
          <span className="min-w-0 flex-1 space-y-2">
            <span className="skeleton block h-3.5 w-[46%]" />
            <span className="skeleton block h-3 w-[70%]" />
            <span className="skeleton block h-4 w-24 rounded-full" />
          </span>
          <span className="skeleton h-8 w-8 shrink-0 rounded-full" />
        </div>
      ))}
      {/* The one thing a screen reader needs to hear while the rows shimmer. */}
      <span role="status" className="sr-only">
        {label}
      </span>
    </>
  );
}

/** The whole zone, still loading: title in place, rows shimmering under it. */
export function SkeletonSection({
  title,
  rows = 4,
  withThumb = true,
  hue = 'teal',
  meta,
}: {
  title: string;
  rows?: number;
  withThumb?: boolean;
  hue?: Hue;
  meta?: string;
}) {
  return (
    <Section title={title} hue={hue} meta={meta}>
      <SkeletonRows count={rows} withThumb={withThumb} label={`Loading ${title}`} />
    </Section>
  );
}

/** A label/value line inside a Panel. */
export function Row({
  label,
  value,
  className = '',
}: {
  label: string;
  value: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-baseline justify-between gap-4 px-4 py-3.5 ${className}`}>
      <span className="shrink-0 text-[13px] font-medium text-[#4a5468]">{label}</span>
      <span className="min-w-0 text-right text-[14px] font-semibold text-[#0b1220]">{value}</span>
    </div>
  );
}

/** The opener every screen shares: pill eyebrow, editorial title, optional action. */
export function PageHeader({
  eyebrow,
  title,
  action,
  className = '',
}: {
  eyebrow?: string;
  title: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-end justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        {eyebrow ? (
          <span className="eyebrow mb-2.5" data-hue="teal">
            {eyebrow}
          </span>
        ) : null}
        <h1 className="text-[32px] font-extrabold leading-[1.02] tracking-[-0.03em] text-[#0b1220]">{title}</h1>
      </div>
      {action ? <div className="shrink-0 pb-1">{action}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 rounded-[1.4rem] border border-dashed border-[rgba(11,18,32,0.16)] bg-white px-6 py-12 text-center shadow-[0_14px_28px_-22px_rgba(11,18,32,0.35)]">
      {icon ? <div className="mb-1 text-[#8b95a6]">{icon}</div> : null}
      <p className="text-[15px] font-bold tracking-[-0.01em] text-[#0b1220]">{title}</p>
      {body ? <p className="max-w-xs text-[13px] leading-relaxed text-[#4a5468]">{body}</p> : null}
      {action}
    </div>
  );
}

type DragState = {
  pointerId: number;
  startY: number;
  baseY: number;
  y: number;
  lastY: number;
  lastTime: number;
  velocity: number;
  moved: boolean;
};

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<DragState | null>(null);
  const settling = useRef<(() => void) | null>(null);
  const swallowClick = useRef(false);
  const [dragging, setDragging] = useState(false);

  // A sheet always opens at rest.
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (!panel) return;
    panel.style.transform = '';
    panel.style.transition = '';
    panel.style.animation = '';
  }, [open]);

  useEffect(
    () => () => {
      settling.current?.();
    },
    [],
  );

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const panel = panelRef.current;
    const header = headerRef.current;
    const target = event.target as HTMLElement;
    // Grab the sheet by its header — the body keeps its own scrolling.
    if (!panel || !header || !header.contains(target)) return;
    if (target.closest('button, a, input, textarea, select, [role="switch"]')) return;

    // Start from what is on screen right now, never from the logical target.
    const baseY = readTranslateY(panel);
    panel.getAnimations().forEach((animation) => animation.cancel());
    panel.style.animation = 'none';
    panel.style.transition = 'none';
    panel.style.transform = baseY === 0 ? '' : `translateY(${baseY}px)`;

    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      baseY,
      y: baseY,
      lastY: event.clientY,
      lastTime: performance.now(),
      velocity: 0,
      moved: false,
    };
    panel.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const panel = panelRef.current;
    if (!state || !panel || event.pointerId !== state.pointerId) return;

    const dy = event.clientY - state.startY;
    const height = panel.offsetHeight || 640;
    // Down follows the finger 1:1; up resists.
    const y = dy >= 0 ? state.baseY + dy : state.baseY + rubberband(dy, height);
    state.y = y;
    if (Math.abs(dy) > 6) state.moved = true;

    const now = performance.now();
    const elapsed = now - state.lastTime;
    if (elapsed > 0) {
      const instant = ((event.clientY - state.lastY) / elapsed) * 1000;
      // Blend, so a single jittery frame cannot invent a flick.
      state.velocity = state.velocity * 0.55 + instant * 0.45;
      state.lastY = event.clientY;
      state.lastTime = now;
    }

    if (state.moved && !dragging) setDragging(true);
    panel.style.transform = `translateY(${y}px)`;
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    const panel = panelRef.current;
    drag.current = null;
    setDragging(false);
    if (!state || !panel || event.pointerId !== state.pointerId) return;
    if (panel.hasPointerCapture(event.pointerId)) panel.releasePointerCapture(event.pointerId);
    if (state.moved) swallowClick.current = true;

    const height = panel.offsetHeight || 640;
    // Land where the throw was going, not where the finger left off.
    const projected = state.y + project(state.velocity);
    const close = projected > height * 0.4 || state.velocity > 900;

    if (prefersReducedMotion()) {
      panel.style.transition = '';
      if (close) {
        panel.style.animation = 'none';
        panel.style.transform = `translateY(${height}px)`;
        onClose();
      } else {
        panel.style.transform = '';
      }
      return;
    }

    settling.current?.();
    settling.current = spring({
      from: state.y,
      to: close ? height : 0,
      velocity: state.velocity, // no seam between the finger and the animation
      damping: close ? 0.82 : 1, // a little bounce only because a flick preceded it
      response: 0.3,
      onFrame: (y) => {
        panel.style.transform = `translateY(${y}px)`;
      },
      onDone: () => {
        settling.current = null;
        panel.style.transition = '';
        if (close) {
          // Already off screen — suppress the CSS exit so it does not replay.
          panel.style.animation = 'none';
          onClose();
        } else {
          panel.style.transform = '';
          panel.style.animation = '';
        }
      },
    });
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="animate-fade-in sheet-backdrop fixed inset-0 z-50 bg-[rgba(11,18,32,0.45)] backdrop-blur-[2px]" />
        <Dialog.Popup
          ref={panelRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={(event) => {
            if (!swallowClick.current) return;
            swallowClick.current = false;
            event.preventDefault();
            event.stopPropagation();
          }}
          className="animate-sheet-in sheet-panel glass fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-lg rounded-t-[2rem] p-1.5 ring-1 ring-[rgba(11,18,32,0.06)] outline-none"
        >
          <div
            className={`flex max-h-[90vh] flex-col overflow-hidden rounded-t-[1.7rem] bg-white shadow-[0_-24px_60px_-30px_rgba(11,18,32,0.45)] ${
              dragging ? 'pointer-events-none select-none' : ''
            }`}
          >
            <div ref={headerRef} className="cursor-grab touch-none active:cursor-grabbing">
              <div className="pt-2.5">
                <div className="mx-auto h-1.5 w-10 rounded-full bg-[rgba(11,18,32,0.16)]" />
              </div>
              <div className="flex items-center justify-between px-5 pb-3 pt-2.5">
                <Dialog.Title className="text-[17px] font-bold tracking-[-0.02em] text-[#0b1220]">{title}</Dialog.Title>
                <Dialog.Close
                  className="hit rounded-full p-1.5 text-[#4a5468] transition duration-200 [transition-timing-function:var(--ease-out)] hover:bg-[rgba(11,18,32,0.06)] hover:text-[#0b1220]"
                  aria-label="Close"
                >
                  <X size={18} />
                </Dialog.Close>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 pb-5">{children}</div>
            {footer ? (
              <div className="border-t border-[rgba(11,18,32,0.08)] bg-[rgba(11,18,32,0.02)] px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                {footer}
              </div>
            ) : null}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [thumb, setThumb] = useState<{ x: number; width: number } | null>(null);

  // The selection is one thumb that travels, not a class that swaps instantly.
  useLayoutEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const measure = () => {
      const buttons = Array.from(track.querySelectorAll('button'));
      const target = buttons[options.findIndex((option) => option.value === value)];
      if (!target) return;
      setThumb({ x: target.offsetLeft, width: target.offsetWidth });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(track);
    return () => observer.disconnect();
  }, [value, options]);

  return (
    <div
      ref={trackRef}
      className="relative flex rounded-full bg-[rgba(11,18,32,0.06)] p-1 ring-1 ring-[rgba(11,18,32,0.06)] shadow-[inset_0_1px_2px_rgba(11,18,32,0.06)]"
    >
      {thumb ? (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-1 top-1 left-0 rounded-full bg-white ring-1 ring-[rgba(11,18,32,0.07)] shadow-[0_1px_2px_rgba(11,18,32,0.12),0_14px_28px_-18px_rgba(11,18,32,0.55)] transition-[transform,width] duration-300 [transition-timing-function:var(--ease-spring)]"
          style={{ width: thumb.width, transform: `translateX(${thumb.x}px)` }}
        />
      ) : null}
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => {
            pressFeedback();
            onChange(option.value);
          }}
          className={`relative z-10 flex-1 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13px] font-bold transition-colors duration-200 [transition-timing-function:var(--ease-out)] ${
            value === option.value ? 'text-[#0b1220]' : 'text-[#4a5468] hover:text-[#0b1220]'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Alert({
  tone = 'info',
  icon,
  title,
  children,
  action,
}: {
  tone?: 'info' | 'warning' | 'error' | 'success';
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  // Alerts are zones in miniature: the state colour is the ground, and it is loud.
  const hue: Record<string, 'blue' | 'amber' | 'rose' | 'emerald'> = {
    info: 'blue',
    warning: 'amber',
    error: 'rose',
    success: 'emerald',
  };
  const tint = {
    info: 'var(--deck-blue-tint)',
    warning: 'var(--deck-amber-tint)',
    error: 'var(--deck-rose-tint)',
    success: 'var(--deck-emerald-tint)',
  } as const;
  const deep = {
    info: 'var(--deck-blue)',
    warning: 'var(--deck-amber)',
    error: 'var(--deck-rose)',
    success: 'var(--deck-emerald)',
  } as const;

  return (
    <div
      className="flex gap-3 rounded-[1.4rem] p-4"
      data-hue={hue[tone]}
      style={{ background: tint[tone], color: deep[tone], boxShadow: 'inset 0 0 0 1px rgba(11,18,32,0.05)' }}
    >
      {icon ? <div className="mt-0.5 shrink-0">{icon}</div> : null}
      <div className="flex-1">
        <p className="text-[14px] font-bold tracking-[-0.01em]">{title}</p>
        {children ? <div className="mt-1 text-[13px] leading-relaxed opacity-90">{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
