const WIDTH = 340;
const wave = (x: number) => 26 + 8 * Math.sin((x / WIDTH) * Math.PI * 8);
const dunes = (x: number) => 44 - 32 * Math.exp(-(((x - 215) / 62) ** 2)) - 17 * Math.exp(-(((x - 75) / 48) ** 2));

function line(shape: (x: number) => number, to: number) {
  let path = `M0 ${shape(0).toFixed(1)}`;
  for (let x = 4; x < to; x += 4) path += `L${x} ${shape(x).toFixed(1)}`;
  return `${path}L${to.toFixed(1)} ${shape(to).toFixed(1)}`;
}

/** Where they are in the episode, drawn as a wave, or as dunes on members' episodes. The slider over it does the work. */
export function Track({ part, isStorm }: { part: number; isStorm: boolean }) {
  const shape = isStorm ? dunes : wave;
  const x = part * WIDTH;
  return (
    <>
      <svg viewBox={`0 0 ${WIDTH} 52`} preserveAspectRatio="none" aria-hidden="true"><path class="ahead" d={line(shape, WIDTH)} /><path class="heard" d={line(shape, x)} /></svg>
      <svg aria-hidden="true"><circle r="12" cx={`${part * 100}%`} cy={shape(x)} /></svg>
    </>
  );
}
