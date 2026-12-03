import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppProps } from '@/types';
import { Button, IconButton, Icon } from '@/components/ui';
import { vfs } from '@/services/vfs';
import { useMachine } from '@/services/machine';
import { downloadBlob } from '@/services/backup';

/* ---------------------------------------------------------------------------
   Image editor — draw, adjust and transform on a canvas. Nothing is uploaded;
   files come from disk or the VFS and go back the same way.
   ------------------------------------------------------------------------- */

type Tool = 'brush' | 'eraser' | 'line' | 'rect' | 'ellipse';

const TOOLS: { id: Tool; icon: string; label: string }[] = [
  { id: 'brush', icon: 'brush', label: 'Brush' },
  { id: 'eraser', icon: 'eraser', label: 'Eraser' },
  { id: 'line', icon: 'minus', label: 'Line' },
  { id: 'rect', icon: 'square', label: 'Rectangle' },
  { id: 'ellipse', icon: 'circle', label: 'Ellipse' },
];

const MAX_SIDE = 2400;
const HISTORY = 18;

interface Adjust {
  brightness: number;
  contrast: number;
  saturate: number;
  blur: number;
  grayscale: number;
  sepia: number;
  invert: number;
  hue: number;
}

const NEUTRAL: Adjust = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  invert: 0,
  hue: 0,
};

const filterString = (a: Adjust) =>
  `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturate}%) blur(${a.blur}px) grayscale(${a.grayscale}%) sepia(${a.sepia}%) invert(${a.invert}%) hue-rotate(${a.hue}deg)`;

export default function PaintApp({ props, setTitle }: AppProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ x: number; y: number } | null>(null);
  const snapshot = useRef<ImageData | null>(null);
  const history = useRef<ImageData[]>([]);
  const [name, setName] = useState<string>(typeof props.title === 'string' ? props.title : 'canvas.png');
  const [tool, setTool] = useState<Tool>('brush');
  const [colour, setColour] = useState('#00e5ff');
  const [size, setSize] = useState(6);
  const [adjust, setAdjust] = useState<Adjust>(NEUTRAL);
  const [zoom, setZoom] = useState(1);
  const [size$, setSizeLabel] = useState({ w: 0, h: 0 });
  // ref depth mirrored into state so the Undo button knows when there is history
  const [historyDepth, setHistoryDepth] = useState(0);
  const [empty, setEmpty] = useState(true);

  useEffect(() => setTitle(empty ? 'Image editor' : name), [empty, name, setTitle]);

  const ctx = () => canvasRef.current?.getContext('2d', { willReadFrequently: true }) ?? null;

  const pushHistory = useCallback(() => {
    const canvas = canvasRef.current;
    const c = ctx();
    if (!canvas || !c) return;
    history.current.push(c.getImageData(0, 0, canvas.width, canvas.height));
    if (history.current.length > HISTORY) history.current.shift();
    setHistoryDepth(history.current.length);
  }, []);

  const undo = useCallback(() => {
    const canvas = canvasRef.current;
    const c = ctx();
    const prev = history.current.pop();
    if (!canvas || !c || !prev) return;
    if (canvas.width !== prev.width || canvas.height !== prev.height) {
      canvas.width = prev.width;
      canvas.height = prev.height;
    }
    c.putImageData(prev, 0, 0);
    setSizeLabel({ w: prev.width, h: prev.height });
    setHistoryDepth(history.current.length);
  }, []);

  const loadBitmap = useCallback(
    async (blob: Blob, label: string) => {
      const bitmap = await createImageBitmap(blob);
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext('2d', { willReadFrequently: true });
      if (!c) return;
      c.drawImage(bitmap, 0, 0, w, h);
      bitmap.close();
      history.current = [];
      setHistoryDepth(0);
      snapshot.current = null;
      setSizeLabel({ w, h });
      setName(label);
      setEmpty(false);
      setAdjust(NEUTRAL);
      // fit the canvas to the window on first load
      const box = wrapRef.current?.getBoundingClientRect();
      if (box) setZoom(Math.min(1, (box.width - 32) / w, (box.height - 32) / h));
    },
    [],
  );

  // open a file handed to us by Files / the terminal
  useEffect(() => {
    const nodeId = typeof props.nodeId === 'string' ? props.nodeId : null;
    if (!nodeId) return;
    void vfs.readBlob(nodeId).then((blob) => blob && void loadBitmap(blob, vfs.get(nodeId)?.name ?? 'image'));
  }, [props.nodeId, loadBitmap]);

  const pick = (e: React.MouseEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.round((e.clientX - rect.left) * (canvas.width / rect.width)),
      y: Math.round((e.clientY - rect.top) * (canvas.height / rect.height)),
    };
  };

  const onDown = (e: React.MouseEvent) => {
    const point = pick(e);
    const c = ctx();
    if (!point || !c) return;
    pushHistory();
    snapshot.current = c.getImageData(0, 0, canvasRef.current!.width, canvasRef.current!.height);
    drawing.current = point;
    if (tool === 'brush' || tool === 'eraser') {
      c.beginPath();
      c.moveTo(point.x, point.y);
    }
  };

  const onMove = (e: React.MouseEvent) => {
    const start = drawing.current;
    const point = pick(e);
    const c = ctx();
    const canvas = canvasRef.current;
    if (!start || !point || !c || !canvas) return;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = size;
    c.strokeStyle = tool === 'eraser' ? '#ffffff' : colour;
    c.globalCompositeOperation = tool === 'eraser' ? 'destination-out' : 'source-over';

    if (tool === 'brush' || tool === 'eraser') {
      c.lineTo(point.x, point.y);
      c.stroke();
      return;
    }
    // shape tools redraw from the pre-stroke snapshot
    if (snapshot.current) c.putImageData(snapshot.current, 0, 0);
    c.beginPath();
    if (tool === 'line') {
      c.moveTo(start.x, start.y);
      c.lineTo(point.x, point.y);
    } else if (tool === 'rect') {
      c.rect(start.x, start.y, point.x - start.x, point.y - start.y);
    } else {
      c.ellipse(
        (start.x + point.x) / 2,
        (start.y + point.y) / 2,
        Math.abs(point.x - start.x) / 2,
        Math.abs(point.y - start.y) / 2,
        0,
        0,
        Math.PI * 2,
      );
    }
    c.stroke();
  };

  const onUp = () => {
    drawing.current = null;
    snapshot.current = null;
    const c = ctx();
    if (c) c.globalCompositeOperation = 'source-over';
  };

  const commitAdjust = () => {
    const canvas = canvasRef.current;
    const c = ctx();
    if (!canvas || !c || adjust === NEUTRAL) return;
    pushHistory();
    const temp = document.createElement('canvas');
    temp.width = canvas.width;
    temp.height = canvas.height;
    const tc = temp.getContext('2d')!;
    tc.filter = filterString(adjust);
    tc.drawImage(canvas, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(temp, 0, 0);
    setAdjust(NEUTRAL);
  };

  const transform = (kind: 'rotate-cw' | 'rotate-ccw' | 'flip-h' | 'flip-v') => {
    const canvas = canvasRef.current;
    const c = ctx();
    if (!canvas || !c) return;
    pushHistory();
    const temp = document.createElement('canvas');
    temp.width = canvas.width;
    temp.height = canvas.height;
    temp.getContext('2d')!.drawImage(canvas, 0, 0);
    const w = canvas.width;
    const h = canvas.height;
    const swap = kind.startsWith('rotate');
    canvas.width = swap ? h : w;
    canvas.height = swap ? w : h;
    c.save();
    if (kind === 'rotate-cw') {
      c.translate(h, 0);
      c.rotate(Math.PI / 2);
    } else if (kind === 'rotate-ccw') {
      c.translate(0, w);
      c.rotate(-Math.PI / 2);
    } else {
      c.scale(kind === 'flip-h' ? -1 : 1, kind === 'flip-v' ? -1 : 1);
      c.translate(kind === 'flip-h' ? -w : 0, kind === 'flip-v' ? -h : 0);
    }
    c.drawImage(temp, 0, 0);
    c.restore();
    setSizeLabel({ w: canvas.width, h: canvas.height });
  };

  const newCanvas = (w = 1280, h = 720) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, w, h);
    history.current = [];
    setHistoryDepth(0);
    setSizeLabel({ w, h });
    setEmpty(false);
    setName('untitled.png');
  };

  const exportAs = async (type: string, ext: string, quality?: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    if (blob) downloadBlob(blob, name.replace(/\.[a-z]+$/i, '') + ext);
  };

  const saveToPictures = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    const pictures = vfs.children('root').find((n) => n.name === 'Pictures');
    const file = new File([blob], name.replace(/\.[a-z]+$/i, '') + '.png', { type: 'image/png' });
    const node = await vfs.createFile(pictures?.id ?? 'root', file);
    setName(node.name);
    useMachine.getState().notify({ title: 'Saved to Pictures', body: node.name, kind: 'success' });
  };

  return (
    <div className="app paint">
      <header className="app__bar">
        <div className="paint__tools" role="toolbar" aria-label="Drawing tools">
          {TOOLS.map((t) => (
            <IconButton
              key={t.id}
              icon={t.icon}
              label={t.label}
              size={16}
              active={tool === t.id}
              onClick={() => setTool(t.id)}
            />
          ))}
        </div>
        <input type="color" className="color__swatch" aria-label="Brush colour" value={colour} onChange={(e) => setColour(e.target.value)} />
        <label className="paint__field">
          <Icon name="minus" size={12} />
          <input
            className="paint__range"
            type="range"
            min={1}
            max={80}
            value={size}
            aria-label="Brush size"
            onChange={(e) => setSize(Number(e.target.value))}
          />
          <span className="mono text-xs">{size}px</span>
        </label>
        <span className="spacer" />
        <Button size="sm" icon="upload" onClick={() => document.getElementById('paint-file')?.click()}>
          Open
        </Button>
        <input
          id="paint-file"
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void loadBitmap(file, file.name);
            e.target.value = '';
          }}
        />
      </header>

      <div className="paint__body">
        <aside className="paint__side scroll">
          <h3 className="paint__h">Adjust</h3>
          {(
            [
              ['brightness', 0, 200, '%'],
              ['contrast', 0, 200, '%'],
              ['saturate', 0, 200, '%'],
              ['grayscale', 0, 100, '%'],
              ['sepia', 0, 100, '%'],
              ['invert', 0, 100, '%'],
              ['hue', 0, 360, '°'],
              ['blur', 0, 12, 'px'],
            ] as [keyof Adjust, number, number, string][]
          ).map(([key, min, max, unit]) => (
            <label key={key} className="paint__slider">
              <span className="text-xs muted">
                {key} <span className="mono">{adjust[key]}{unit}</span>
              </span>
              <input
                type="range"
                className="slider"
                aria-label={key}
                min={min}
                max={max}
                step={key === 'blur' ? 0.5 : 1}
                value={adjust[key]}
                onChange={(e) => setAdjust((a) => ({ ...a, [key]: Number(e.target.value) }))}
                onPointerUp={commitAdjust}
                onKeyUp={commitAdjust}
              />
            </label>
          ))}
          <div className="row">
            <Button size="sm" onClick={commitAdjust}>
              Apply
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setAdjust(NEUTRAL)}>
              Reset
            </Button>
          </div>

          <h3 className="paint__h">Transform</h3>
          <div className="row wrap">
            <Button size="sm" icon="rotate-ccw" onClick={() => transform('rotate-ccw')}>
              Left
            </Button>
            <Button size="sm" icon="rotate-cw" onClick={() => transform('rotate-cw')}>
              Right
            </Button>
            <Button size="sm" icon="flip-h" onClick={() => transform('flip-h')}>
              Flip
            </Button>
            <Button size="sm" icon="flip-v" onClick={() => transform('flip-v')}>
              Flop
            </Button>
          </div>

          <h3 className="paint__h">Export</h3>
          <div className="col">
            <Button size="sm" block icon="download" onClick={() => void exportAs('image/png', '.png')}>
              PNG
            </Button>
            <Button size="sm" block icon="download" onClick={() => void exportAs('image/jpeg', '.jpg', 0.92)}>
              JPEG
            </Button>
            <Button size="sm" block icon="download" onClick={() => void exportAs('image/webp', '.webp', 0.92)}>
              WebP
            </Button>
            <Button size="sm" block variant="primary" icon="save" onClick={() => void saveToPictures()}>
              Save to Pictures
            </Button>
          </div>
        </aside>

        <div className="paint__stage" ref={wrapRef}>
          {empty && (
            <div className="paint__empty">
              <Icon name="image" size={40} />
              <p className="muted">Open an image, or start on a blank canvas.</p>
              <div className="row">
                <Button icon="upload" onClick={() => document.getElementById('paint-file')?.click()}>
                  Open image
                </Button>
                <Button variant="primary" icon="plus" onClick={() => newCanvas()}>
                  New canvas
                </Button>
              </div>
            </div>
          )}
          <canvas
            ref={canvasRef}
            className="paint__canvas"
            style={{ display: empty ? 'none' : 'block', width: size$.w * zoom, height: size$.h * zoom }}
            onMouseDown={onDown}
            onMouseMove={onMove}
            onMouseUp={onUp}
            onMouseLeave={onUp}
          />
        </div>
      </div>

      <footer className="app__foot row">
        <span className="text-xs muted mono">
          {size$.w}×{size$.h}
        </span>
        <span className="spacer" />
        <Button size="sm" icon="undo" onClick={undo} disabled={historyDepth === 0}>
          Undo
        </Button>
        <label className="paint__zoom">
          <span className="text-xs muted mono">{Math.round(zoom * 100)}%</span>
          <input
            className="slider"
            type="range"
            aria-label="Zoom"
            min={10}
            max={400}
            step={5}
            value={zoom * 100}
            onChange={(e) => setZoom(Number(e.target.value) / 100)}
          />
        </label>
      </footer>
    </div>
  );
}
