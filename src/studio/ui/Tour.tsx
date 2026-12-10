import { createPortal } from 'react-dom';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '@/services/i18n';

/* Four coach-mark steps anchored to real shell regions. Shown once per
   device (localStorage), skippable at any point, keyboard-reachable. No
   third-party tour lib: this is 90 lines of positioning. */

interface Step {
  sel: string;
  place: 'right' | 'left' | 'up' | 'down';
}

const STEPS: Step[] = [
  { sel: '.studio__tools', place: 'down' },
  { sel: '.studio__panel', place: 'left' },
  { sel: '.studio__pages', place: 'up' },
  { sel: '.studio__bar', place: 'down' },
];

export const TOUR_FLAG = 'studio.tour.seen';

export function Tour({ onDone }: { onDone: () => void }): React.ReactElement | null {
  const t = useT();
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const step = STEPS[i]!;

  useLayoutEffect(() => {
    const el = document.querySelector(step.sel);
    setBox(el ? el.getBoundingClientRect() : null);
  }, [i, step.sel]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done();
    };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  });

  const done = (): void => {
    try {
      localStorage.setItem(TOUR_FLAG, '1');
    } catch {
      /* private mode: the tour simply shows again */
    }
    onDone();
  };

  if (!box) return null;
  const vw = innerWidth;
  const vh = innerHeight;
  const W = Math.min(300, vw - 24);
  let left = 0;
  let top = 0;
  if (step.place === 'down') {
    left = Math.min(vw - W - 12, Math.max(12, box.left + box.width / 2 - W / 2));
    top = Math.min(vh - 150, box.bottom + 10);
  } else if (step.place === 'up') {
    left = Math.min(vw - W - 12, Math.max(12, box.left + box.width / 2 - W / 2));
    top = Math.max(12, box.top - 140);
  } else if (step.place === 'right') {
    left = Math.min(vw - W - 12, box.right + 12);
    top = Math.max(60, box.top + 40);
  } else {
    left = Math.max(12, box.left - W - 12);
    top = Math.max(60, box.top + 40);
  }

  return createPortal(
    <div
      ref={bubble}
      className="studio__tour"
      role="dialog"
      aria-label={t(`studio.tour.${i}.t`)}
      style={{ left, top, width: W }}
      data-testid="studio-tour"
    >
      <div className="studio__tour-dots" aria-hidden>
        {STEPS.map((_, k) => (
          <span key={k} className={k === i ? 'is-on' : ''} />
        ))}
      </div>
      <b>{t(`studio.tour.${i}.t`)}</b>
      <p>{t(`studio.tour.${i}.b`)}</p>
      <div className="studio__tour-nav">
        <button type="button" className="p-btn" onClick={done}>
          {t('studio.tour.skip')}
        </button>
        <button
          type="button"
          className="p-btn p-btn--go"
          onClick={() => (i === STEPS.length - 1 ? done() : setI(i + 1))}
          data-testid="studio-tour-next"
        >
          {i === STEPS.length - 1 ? t('studio.tour.gotit') : t('studio.tour.next')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
