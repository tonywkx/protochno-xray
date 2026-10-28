import type { Point } from '@pps/model';
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type PointerEvent,
  type RefObject,
} from 'react';
import { panViewBox, viewBoxAround, zoomViewBox, type ViewBox } from '../photos/view-box';

// Масштаб и сдвиг SVG: колесо, щипок двумя пальцами, перетаскивание. Тап без сдвига
// и перетаскивание элемента с `data-drag` отдаются наружу в координатах SVG.

/** Сдвиг пальца до этого числа пикселей — ещё тап. */
const TAP_SLOP = 6;

interface PanZoomOptions {
  /** Что показать сразу, в единицах SVG. */
  content: ViewBox;
  /** Тап без сдвига: точка в единицах SVG и элемент, которого коснулись. */
  onTap: (point: Point, target: Element) => void;
  /**
   * Перетаскивание элемента с `data-drag`: его значение и точка. `end` — палец отпущен,
   * `cancel` — жест прерван вторым пальцем или системой, и элемент возвращается на место.
   */
  onDrag?: (key: string, point: Point, phase: DragPhase) => void;
}

export type DragPhase = 'move' | 'end' | 'cancel';

interface Gesture {
  start: Point;
  moved: boolean;
  /** Элемент под пальцем в начале: после захвата указателя события приходят от самого SVG. */
  target: Element | undefined;
  drag: string | undefined;
}

/** `ref` — SVG, которым управляет хук: его создаёт вызывающий и вешает на `<svg>`. */
export function usePanZoom(
  ref: RefObject<SVGSVGElement | null>,
  { content, onTap, onDrag }: PanZoomOptions,
) {
  const [view, setView] = useState(() => viewBoxAround(content, 0.03));
  /** Размер SVG на экране, пиксели: от него размер меток. */
  const [size, setSize] = useState({ width: 1, height: 1 });
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture>(undefined);
  const limits = { min: content.width / 60, max: content.width * 3 };

  const toSvg = (client: Point): Point => {
    const matrix = ref.current?.getScreenCTM()?.inverse();
    const point = new DOMPoint(client.x, client.y).matrixTransform(matrix);
    return { x: point.x, y: point.y };
  };

  const handleWheel = useEffectEvent((event: WheelEvent) => {
    event.preventDefault();
    const at = toSvg({ x: event.clientX, y: event.clientY });
    setView((current) => zoomViewBox(current, at, Math.exp(-event.deltaY * 0.002), limits));
  });

  useEffect(() => {
    const svg = ref.current;
    if (!svg) {
      return undefined;
    }
    // React вешает wheel пассивным, а без preventDefault прокручивается страница.
    const wheel = (event: WheelEvent) => {
      handleWheel(event);
    };
    svg.addEventListener('wheel', wheel, { passive: false });
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        setSize({ width: entry.contentRect.width || 1, height: entry.contentRect.height || 1 });
      }
    });
    observer.observe(svg);
    return () => {
      svg.removeEventListener('wheel', wheel);
      observer.disconnect();
    };
  }, [ref]);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const client = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, client);
    if (pointers.current.size === 1) {
      const target = event.target instanceof Element ? event.target : undefined;
      gesture.current = {
        start: client,
        moved: false,
        target,
        drag: target?.closest('[data-drag]')?.getAttribute('data-drag') ?? undefined,
      };
    } else if (gesture.current) {
      // Второй палец — щипок: ни тапа, ни перетаскивания метки.
      const { drag } = gesture.current;
      if (drag !== undefined) {
        onDrag?.(drag, toSvg(client), 'cancel');
      }
      gesture.current = { ...gesture.current, moved: true, drag: undefined };
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) {
      return;
    }
    const client = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, client);
    const others = [...pointers.current].filter(([id]) => id !== event.pointerId);
    const other = others[0]?.[1];

    if (other) {
      const before = midpoint(previous, other);
      const after = midpoint(client, other);
      const factor =
        Math.hypot(client.x - other.x, client.y - other.y) /
        Math.max(Math.hypot(previous.x - other.x, previous.y - other.y), 1);
      const from = toSvg(before);
      const to = toSvg(after);
      setView((current) =>
        zoomViewBox(
          panViewBox(current, { x: to.x - from.x, y: to.y - from.y }),
          to,
          factor,
          limits,
        ),
      );
      return;
    }

    const current = gesture.current;
    if (!current) {
      return;
    }
    if (
      !current.moved &&
      Math.hypot(client.x - current.start.x, client.y - current.start.y) > TAP_SLOP
    ) {
      current.moved = true;
    }
    if (!current.moved) {
      return;
    }
    if (current.drag !== undefined) {
      onDrag?.(current.drag, toSvg(client), 'move');
    } else {
      const from = toSvg(previous);
      const to = toSvg(client);
      setView((view) => panViewBox(view, { x: to.x - from.x, y: to.y - from.y }));
    }
  };

  const finish = (event: PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    const current = gesture.current;
    if (pointers.current.size > 0 || !current) {
      return;
    }
    gesture.current = undefined;
    const point = toSvg({ x: event.clientX, y: event.clientY });
    if (!current.moved && event.type === 'pointerup' && current.target) {
      onTap(point, current.target);
    } else if (current.drag !== undefined) {
      onDrag?.(current.drag, point, event.type === 'pointerup' ? 'end' : 'cancel');
    }
  };

  return {
    viewBox: `${String(view.x)} ${String(view.y)} ${String(view.width)} ${String(view.height)}`,
    /** Единиц SVG в пикселе экрана: метки и линии одного размера при любом масштабе. */
    unit: Math.max(view.width / size.width, view.height / size.height),
    handlers: { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish },
  };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
