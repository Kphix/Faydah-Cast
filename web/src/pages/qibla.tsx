import { useEffect, useRef, useState } from "preact/hooks";
import { brand } from "../../../brand/brand";
import { daily } from "../wording";
import { northOffset, startCompass } from "../compass";
import { qiblaFrom } from "../prayer";
import { FACING, type Opened, openSight, QiblaCamera } from "../QiblaCamera";
import { between, toKaaba } from "../sight";
import { Problem, useTitle } from "../ui";
import { type Where, where } from "../where";
import { WherePicker } from "../WherePicker";
import { say } from "../say";

/** So near the Kaaba, a place rounded to a kilometre or a city can't give its direction. */
const TOO_NEAR_KM = 30;
const SILENT_MS = 4000;
const POINTS = [say`north`, say`north-east`, say`east`, say`south-east`, say`south`, say`south-west`, say`west`, say`north-west`];

function Dial({ here }: { here: Where }) {
  const bearing = qiblaFrom(here);
  const [facing, setFacing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => { void northOffset(here.latitude, here.longitude).then(setOffset); }, [here]);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [opening, setOpening] = useState(false);
  const isHere = useRef(true);
  useEffect(() => () => { isHere.current = false; stop.current?.(); }, []);

  const look = async () => {
    setError(null);
    setOpening(true);
    try {
      const ready = await openSight();
      // They may have left while the phone was asking.
      if (isHere.current) setOpened(ready);
      else ready.close();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setOpening(false);
    }
  };
  const start = async () => {
    setError(null);
    stop.current?.();
    let heard = false;
    try {
      stop.current = await startCompass((degrees) => { heard = true; setFacing(degrees); });
      setTimeout(() => { if (!heard) setError(say`This device isn't giving a compass reading. Use the direction above with another compass.`); }, SILENT_MS);
    } catch (problem) {
      setError((problem as Error).message);
    }
  };
  const north = facing === null ? 0 : -(facing + offset);
  const turn = facing === null ? null : between(facing + offset, bearing);
  const there = turn !== null && Math.abs(turn) <= FACING;
  return (
    <>
      <svg class={`dial${there ? " there" : ""}`} viewBox="-110 -110 220 220" role="img" aria-label={say`The Qiblah is ${Math.round(bearing)} degrees from north`}>
        <circle r="100" />
        <g transform={`rotate(${north})`}>
          {[say`N`, say`E`, say`S`, say`W`].map((point, i) => <text key={point} transform={`rotate(${i * 90}) translate(0 -80)`} text-anchor="middle">{point}</text>)}
          <path transform={`rotate(${bearing})`} d="M0 -72 14 -40 4 -44 4 50 -4 50 -4 -44 -14 -40z" />
        </g>
        <path class="top" d="M0 -108 6 -98 -6 -98z" />
      </svg>
      <p role="status"><strong>{turn === null ? say`${Math.round(bearing)}° from north, towards the ${POINTS[Math.round(bearing / 45) % 8]}` : there ? say`You are facing the Qiblah` : turn > 0 ? say`Turn right` : say`Turn left`}</strong></p>
      {toKaaba(here) < TOO_NEAR_KM && <p>{say`You are very close to the Kaaba, so this may point the wrong way. Follow the direction of the mosque you are in.`}</p>}
      {brand.features.qiblaCamera && (
        <>
          <button class="primary" disabled={opening} onClick={() => void look()}>{opening ? say`Opening the camera` : say`See it through your camera`}</button>
          <p class="meta">{say`The picture stays on your screen. Nothing is recorded or sent.`}</p>
        </>
      )}
      {facing === null ? (
        <>
          <p>{say`The arrow is drawn with north at the top. To make it follow your phone, use the compass.`}</p>
          <button class={brand.features.qiblaCamera ? "quiet" : "primary"} onClick={() => void start()}>{say`Use the compass`}</button>
        </>
      ) : <p class="meta">{say`Hold your phone flat, away from metal, magnets and cars. If it seems wrong, move the phone in a figure of eight.`}</p>}
      {error && <Problem message={error} />}
      {opened && <QiblaCamera here={here} bearing={bearing} offset={offset} opened={opened} onClose={(problem) => { setOpened(null); if (problem) setError(problem); }} />}
    </>
  );
}

export function QiblaPage() {
  useTitle(daily.qibla.name);
  const here = where.use();
  return (
    <div class="narrow">
      <h1>{daily.qibla.name}</h1>
      <WherePicker />
      {here && <Dial key={`${here.latitude},${here.longitude}`} here={here} />}
    </div>
  );
}
