// Hands the microphone's sound to the page in pieces of about a twentieth of a second. Runs apart from the page, so a busy page doesn't drop any.
const PIECE = 2304;

class Mic extends AudioWorkletProcessor {
  piece = new Float32Array(PIECE);
  filled = 0;
  process([input]) {
    const block = input[0] ?? new Float32Array(128); // No sound at all still takes its time.
    for (let i = 0; i < block.length; i++) {
      this.piece[this.filled++] = block[i];
      if (this.filled < PIECE) continue;
      this.port.postMessage(this.piece, [this.piece.buffer]);
      this.piece = new Float32Array(PIECE);
      this.filled = 0;
    }
    return true;
  }
}
registerProcessor("mic", Mic);
