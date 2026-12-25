import { useEffect, useRef, useState } from "preact/hooks";
import { Problem } from "../ui";

/** The saved picture's height. Sharp on any phone, and well under the 5 MB limit. */
const TALL = 1400;
/** How far they can zoom in, compared with just filling the frame. */
const CLOSEST = 4;
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] };

/** `zoom` is 1 when the whole picture fits in the frame. `x` and `y` are how far its middle is from the frame's, in frame widths. */
interface View { zoom: number; x: number; y: number }

/** The picture's size inside a frame one wide, before zooming. */
function fitted(picture: ImageBitmap, shape: number): [number, number] {
  const scale = Math.min(1 / picture.width, 1 / shape / picture.height);
  return [picture.width * scale, picture.height * scale];
}
const filling = (picture: ImageBitmap, shape: number) => { const [wide, tall] = fitted(picture, shape); return Math.max(1 / wide, 1 / shape / tall); };

/** Keeps the zoom in range, and the picture's edges from coming inside the frame. */
function inRange(picture: ImageBitmap, shape: number, { zoom, x, y }: View): View {
  const [wide, tall] = fitted(picture, shape);
  const size = Math.min(CLOSEST * filling(picture, shape), Math.max(1, zoom));
  const hold = (value: number, spare: number) => { const most = Math.max(0, spare / 2); return Math.min(most, Math.max(-most, value)); };
  return { zoom: size, x: hold(x, wide * size - 1), y: hold(y, tall * size - 1 / shape) };
}

/** Draws what will be saved. The same drawing is shown on screen, so what they see is what they get. */
function draw(canvas: HTMLCanvasElement, picture: ImageBitmap, shape: number, { zoom, x, y }: View, tall: number) {
  canvas.height = tall;
  canvas.width = Math.round(tall * shape);
  const pen = canvas.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  const [wide, high] = fitted(picture, shape).map((side) => side * zoom * canvas.width) as [number, number];
  // Any space around the picture is filled with a soft, blurred copy of it.
  const cover = filling(picture, shape);
  const [backWide, backHigh] = fitted(picture, shape).map((side) => side * cover * 1.2 * canvas.width) as [number, number];
  pen.fillStyle = "#414b3b";
  pen.fillRect(0, 0, canvas.width, canvas.height);
  if (zoom < cover) {
    // Shrinking it to a few dots and stretching it again blurs it in every browser. Safari has no blur filter for canvases.
    const dots = document.createElement("canvas");
    dots.width = dots.height = 12;
    dots.getContext("2d")!.drawImage(picture, 0, 0, 12, 12);
    pen.globalAlpha = 0.7;
    pen.drawImage(dots, (canvas.width - backWide) / 2, (canvas.height - backHigh) / 2, backWide, backHigh);
    pen.globalAlpha = 1;
  }
  pen.drawImage(picture, canvas.width / 2 + x * canvas.width - wide / 2, canvas.height / 2 + y * canvas.width - high / 2, wide, high);
}

function Cropper({ picture, shape, onDone, onClose }: { picture: ImageBitmap; shape: number; onDone: (picture: Blob) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const [view, setView] = useState<View>({ zoom: filling(picture, shape), x: 0, y: 0 });
  const change = (next: (view: View) => View) => setView((current) => inRange(picture, shape, next(current)));
  /** Zooms around the frame's middle, so what is in the middle stays there. */
  const zoomBy = (times: number) => change((now) => {
    const { zoom } = inRange(picture, shape, { ...now, zoom: now.zoom * times });
    return { zoom, x: (now.x * zoom) / now.zoom, y: (now.y * zoom) / now.zoom };
  });
  useEffect(() => dialog.current!.showModal(), []);
  useEffect(() => draw(canvas.current!, picture, shape, view, 700), [picture, shape, view]);
  useEffect(() => {
    // Added by hand, because a page may only stop the scroll when it says so up front.
    const wheel = (event: WheelEvent) => { event.preventDefault(); zoomBy(Math.exp(-event.deltaY / 500)); };
    const frame = canvas.current!;
    frame.addEventListener("wheel", wheel, { passive: false });
    return () => frame.removeEventListener("wheel", wheel);
  }, []);

  const move = (event: PointerEvent) => {
    const before = fingers.current.get(event.pointerId);
    if (!before) return;
    const after = { x: event.clientX, y: event.clientY };
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    fingers.current.set(event.pointerId, after);
    const width = canvas.current!.clientWidth;
    // Two fingers share the move, and each step apart or together zooms.
    const share = other ? 2 : 1;
    if (other) zoomBy(Math.hypot(after.x - other.x, after.y - other.y) / Math.max(1, Math.hypot(before.x - other.x, before.y - other.y)));
    change((now) => ({ ...now, x: now.x + (after.x - before.x) / width / share, y: now.y + (after.y - before.y) / width / share }));
  };
  const lift = (event: PointerEvent) => { fingers.current.delete(event.pointerId); };
  const save = () => {
    const final = document.createElement("canvas");
    draw(final, picture, shape, view, TALL);
    final.toBlob((blob) => { if (blob) onDone(blob); }, "image/jpeg", 0.88);
  };
  const cover = filling(picture, shape);
  return (
    <dialog class="sheet cropper" ref={dialog} aria-label="Adjust the picture" onClose={onClose}>
      <h2>Adjust the picture</h2>
      <canvas
        ref={canvas} tabIndex={0} role="img" aria-label="Your picture. Drag it, or use the arrow keys, to move it."
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); }}
        onPointerMove={move} onPointerUp={lift} onPointerCancel={lift}
        onKeyDown={(event) => {
          const step = ARROWS[event.key];
          if (!step) return;
          event.preventDefault();
          change((now) => ({ ...now, x: now.x + step[0], y: now.y + step[1] }));
        }}
      />
      <p class="meta">Drag to move it. Pinch, scroll or use the slider to resize it.</p>
      <label>Size<input type="range" min={0} max={1} step="any" value={Math.log(view.zoom) / Math.log(CLOSEST * cover)} onInput={(event) => zoomBy((CLOSEST * cover) ** Number(event.currentTarget.value) / view.zoom)} /></label>
      <div class="actions">
        <button type="button" class="quiet" onClick={() => change(() => ({ zoom: 1, x: 0, y: 0 }))}>Show it all</button>
        <button type="button" class="quiet" onClick={() => change(() => ({ zoom: cover, x: 0, y: 0 }))}>Fill the frame</button>
      </div>
      <div class="actions"><button type="button" class="primary" onClick={save}>Use this picture</button><button type="button" class="quiet" onClick={() => dialog.current!.close()}>Cancel</button></div>
    </dialog>
  );
}

/** Choosing a picture, then moving, resizing and cropping it before it is saved. `current` can be adjusted again later. */
export function PictureInput({ label, hint, current, shape = 1, disabled, onPicture }: { label: string; hint: string; current: string | null; shape?: number; disabled?: boolean; onPicture: (picture: Blob) => void }) {
  const [picture, setPicture] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = async (find: () => Promise<Blob>) => {
    setError(null);
    try {
      setPicture(await createImageBitmap(await find()));
    } catch {
      setError("This picture couldn't be opened. Try a JPG, PNG or WebP.");
    }
  };
  return (
    <div class="picture-input">
      <label>{label}<input type="file" accept="image/*" disabled={disabled} onChange={(event) => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        if (file) void open(async () => file).then(() => { input.value = ""; });
      }} /><span class="meta">{hint}</span></label>
      {current && <button type="button" class="quiet" disabled={disabled} onClick={() => void open(async () => (await fetch(current)).blob())}>Adjust the picture</button>}
      {error && <Problem message={error} />}
      {picture && <Cropper picture={picture} shape={shape} onClose={() => setPicture(null)} onDone={(blob) => { setPicture(null); onPicture(blob); }} />}
    </div>
  );
}
