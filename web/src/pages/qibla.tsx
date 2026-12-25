import { useEffect, useRef, useState } from "preact/hooks";
import { daily } from "../../../brand/daily";
import { northOffset, startCompass } from "../compass";
import { qiblaFrom } from "../prayer";
import { Link } from "../router";
import { Problem, useTitle } from "../ui";
import { type Where, where } from "../where";
import { WherePicker } from "../WherePicker";

/** Within this many degrees counts as facing it. Phone compasses aren't more exact than this. */
const FACING = 5;
const SILENT_MS = 4000;
const POINTS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

function Dial({ here }: { here: Where }) {
  const bearing = qiblaFrom(here);
  const [facing, setFacing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => { void northOffset(here.latitude, here.longitude).then(setOffset); }, [here]);
  useEffect(() => () => stop.current?.(), []);

  const start = async () => {
    setError(null);
    stop.current?.();
    let heard = false;
    try {
      stop.current = await startCompass((degrees) => { heard = true; setFacing(degrees); });
      setTimeout(() => { if (!heard) setError("This device isn't giving a compass reading. Use the direction above with another compass."); }, SILENT_MS);
    } catch (problem) {
      setError((problem as Error).message);
    }
  };
  const north = facing === null ? 0 : -(facing + offset);
  // From -180 to 180: how far to turn, and which way.
  const turn = facing === null ? null : ((((bearing + north) % 360) + 540) % 360) - 180;
  const there = turn !== null && Math.abs(turn) <= FACING;
  return (
    <>
      <svg class={`dial${there ? " there" : ""}`} viewBox="-110 -110 220 220" role="img" aria-label={`The Qiblah is ${Math.round(bearing)} degrees from north`}>
        <circle r="100" />
        <g transform={`rotate(${north})`}>
          {["N", "E", "S", "W"].map((point, i) => <text key={point} transform={`rotate(${i * 90}) translate(0 -80)`} text-anchor="middle">{point}</text>)}
          <path transform={`rotate(${bearing})`} d="M0 -72 14 -40 4 -44 4 50 -4 50 -4 -44 -14 -40z" />
        </g>
        <path class="top" d="M0 -108 6 -98 -6 -98z" />
      </svg>
      <p role="status"><strong>{turn === null ? `${Math.round(bearing)}° from north, towards the ${POINTS[Math.round(bearing / 45) % 8]}` : there ? "You are facing the Qiblah" : `Turn ${turn > 0 ? "right" : "left"}`}</strong></p>
      {facing === null ? (
        <>
          <p>The arrow is drawn with north at the top. To make it follow your phone, use the compass.</p>
          <button class="primary" onClick={() => void start()}>Use the compass</button>
        </>
      ) : <p class="meta">Hold your phone flat, away from metal, magnets and cars. If it seems wrong, move the phone in a figure of eight.</p>}
      {error && <Problem message={error} />}
    </>
  );
}

export function QiblaPage() {
  useTitle(daily.qibla.name);
  const here = where.use();
  return (
    <div class="narrow">
      <p><Link to="/daily">{daily.title}</Link></p>
      <h1>{daily.qibla.name}</h1>
      <WherePicker />
      {here && <Dial key={`${here.latitude},${here.longitude}`} here={here} />}
    </div>
  );
}
