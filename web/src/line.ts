/** An open line to a live class. It opens again by itself until it is closed here, waiting a little longer each time. */
export interface Line { send: (data: string | ArrayBuffer) => boolean; close: () => void }

const LONGEST_WAIT_MS = 10_000;
/** A lost signal doesn't always say so. The line is asked for a sign of life this often, and given up on if none comes. */
const PING_EVERY_MS = 8_000;
const PONG_WITHIN_MS = 5_000;

interface Options<T> {
  onOpen?: () => void;
  onMessage: (message: T) => void;
  /** The line dropped. Return false to stop trying, such as when a newer page has taken over. */
  onLost: (code: number) => boolean;
}

export function openLine<T>(path: string, { onOpen, onMessage, onLost }: Options<T>): Line {
  let socket: WebSocket;
  let tries = 0;
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let silent: ReturnType<typeof setTimeout> | undefined;
  const open = () => {
    socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api${path}`);
    const mine = socket;
    mine.onopen = () => { tries = 0; onOpen?.(); };
    mine.onmessage = ({ data }) => {
      if (closed || mine !== socket || over) return;
      clearTimeout(silent);
      if (data !== "pong") onMessage(JSON.parse(data as string) as T);
    };
    let over = false;
    lose = (code) => {
      if (closed || mine !== socket || over) return;
      over = true;
      clearTimeout(silent);
      mine.close(); // Does nothing if it has closed already.
      if (onLost(code) && !closed) timer = setTimeout(open, Math.min(LONGEST_WAIT_MS, 500 * 2 ** tries++));
    };
    mine.onclose = ({ code }) => { if (mine === socket) lose(code); };
  };
  let lose: (code: number) => void = () => {};
  const pings = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) return;
    clearTimeout(silent);
    const asked = socket;
    silent = setTimeout(() => { if (asked === socket) lose(0); }, PONG_WITHIN_MS);
    socket.send("ping");
  }, PING_EVERY_MS);
  // A phone that has just come back online shouldn't sit out the wait.
  const hurry = () => {
    if (closed || socket.readyState < WebSocket.CLOSING) return;
    clearTimeout(timer);
    open();
  };
  addEventListener("online", hurry);
  open();
  return {
    send(data) {
      if (socket.readyState !== WebSocket.OPEN) return false;
      socket.send(data);
      return true;
    },
    close() {
      closed = true;
      clearTimeout(timer);
      clearTimeout(silent);
      clearInterval(pings);
      removeEventListener("online", hurry);
      socket.close();
    },
  };
}
