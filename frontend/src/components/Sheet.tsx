import { type ReactNode, useEffect, useRef } from 'react';

export type Snap = 'peek' | 'half' | 'full';

interface Props {
  snap: Snap;
  onSnap: (snap: Snap) => void;
  children: ReactNode;
}

const ORDER: Snap[] = ['full', 'half', 'peek'];
/** Movement before a touch counts as a drag and not as a tap. */
const SLOP = 6;
/** How far a flick carries the sheet, in milliseconds at its last speed. */
const GLIDE_MS = 220;

/**
 * The panel over the map. It can be swiped between three heights. Beside a wide
 * map it is a fixed column instead, and styles.css switches the swiping off.
 */
export function Sheet({ snap, onSnap, children }: Props) {
  const sheet = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const latest = useRef({ snap, onSnap });
  useEffect(() => {
    latest.current = { snap, onSnap };
    if (snap !== 'full') body.current?.scrollTo({ top: 0 });
  }, [snap, onSnap]);

  useEffect(() => {
    const panel = sheet.current;
    const content = body.current;
    if (!panel || !content) return;
    let drag: {
      x: number;
      y: number;
      active: boolean | null;
      lastY: number;
      lastTime: number;
      speed: number;
    } | null = null;

    const begin = (x: number, y: number, time: number) => {
      drag = { x, y, active: null, lastY: y, lastTime: time, speed: 0 };
    };
    /** Returns whether the sheet, not its content, takes this movement. */
    const move = (x: number, y: number, time: number, fromHandle: boolean): boolean => {
      if (!drag) return false;
      const [dx, dy] = [x - drag.x, y - drag.y];
      if (drag.active === null) {
        if (Math.hypot(dx, dy) < SLOP) return false;
        const scrolls = latest.current.snap === 'full' && (dy < 0 || content.scrollTop > 0);
        drag.active = Math.abs(dy) > Math.abs(dx) && (fromHandle || !scrolls);
        if (drag.active) panel.dataset.dragging = 'true';
      }
      if (!drag.active) return false;
      const elapsed = time - drag.lastTime;
      if (elapsed > 0) drag.speed = (y - drag.lastY) / elapsed;
      drag.lastY = y;
      drag.lastTime = time;
      panel.style.setProperty('--drag', `${dy}px`);
      return true;
    };
    const end = (time: number): boolean => {
      const finished = drag;
      drag = null;
      if (!finished?.active) return false;
      const speed = time - finished.lastTime < 80 ? finished.speed : 0;
      const landing = panel.getBoundingClientRect().top + speed * GLIDE_MS;
      const height = window.innerHeight;
      const tops: Record<Snap, number> = {
        full: height - panel.offsetHeight,
        half: height * 0.5,
        peek: height - peekHeight(panel),
      };
      const nearest = ORDER.reduce((best, item) =>
        Math.abs(tops[item] - landing) < Math.abs(tops[best] - landing) ? item : best,
      );
      delete panel.dataset.dragging;
      panel.style.removeProperty('--drag');
      latest.current.onSnap(nearest);
      return true;
    };

    const isColumn = () => getComputedStyle(panel).getPropertyValue('--column').trim() === '1';
    const onHandle = (event: Event) =>
      event.target instanceof Element && event.target.closest('.sheet-handle') !== null;

    const touchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (isColumn() || event.touches.length !== 1 || !touch) drag = null;
      else begin(touch.clientX, touch.clientY, event.timeStamp);
    };
    const touchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (touch && move(touch.clientX, touch.clientY, event.timeStamp, onHandle(event))) {
        if (event.cancelable) event.preventDefault();
      }
    };
    const touchEnd = (event: TouchEvent) => {
      // A finished drag must not also press what lies under the finger.
      if (end(event.timeStamp) && event.cancelable) event.preventDefault();
    };

    // A mouse drags by the handle only, so text elsewhere can be selected.
    const mouseMove = (event: PointerEvent) => {
      move(event.clientX, event.clientY, event.timeStamp, true);
    };
    const mouseUp = (event: PointerEvent) => {
      window.removeEventListener('pointermove', mouseMove);
      window.removeEventListener('pointerup', mouseUp);
      if (end(event.timeStamp)) {
        const swallow = (click: Event) => {
          click.stopPropagation();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        window.setTimeout(() => {
          window.removeEventListener('click', swallow, { capture: true });
        });
      }
    };
    const mouseDown = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !onHandle(event) || isColumn()) return;
      begin(event.clientX, event.clientY, event.timeStamp);
      window.addEventListener('pointermove', mouseMove);
      window.addEventListener('pointerup', mouseUp);
    };

    // React attaches passive touch listeners, which can't stop the page moving.
    panel.addEventListener('touchstart', touchStart, { passive: true });
    panel.addEventListener('touchmove', touchMove, { passive: false });
    panel.addEventListener('touchend', touchEnd);
    panel.addEventListener('touchcancel', touchEnd);
    panel.addEventListener('pointerdown', mouseDown);
    return () => {
      panel.removeEventListener('touchstart', touchStart);
      panel.removeEventListener('touchmove', touchMove);
      panel.removeEventListener('touchend', touchEnd);
      panel.removeEventListener('touchcancel', touchEnd);
      panel.removeEventListener('pointerdown', mouseDown);
      window.removeEventListener('pointermove', mouseMove);
      window.removeEventListener('pointerup', mouseUp);
    };
  }, []);

  return (
    <main ref={sheet} className="sheet" data-snap={snap}>
      <button
        type="button"
        className="sheet-handle"
        aria-expanded={snap !== 'peek'}
        aria-label={snap === 'full' ? 'Show the map' : 'Show more'}
        onClick={() => {
          onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'peek');
        }}
      />
      <div
        ref={body}
        className="sheet-body"
        onFocus={(event) => {
          // Someone moving by keyboard must see what they have reached.
          if (snap === 'peek' && event.target.matches(':focus-visible')) onSnap('half');
        }}
      >
        {children}
      </div>
    </main>
  );
}

const peekHeight = (panel: HTMLElement) =>
  Number.parseFloat(getComputedStyle(panel).getPropertyValue('--peek')) || 150;
