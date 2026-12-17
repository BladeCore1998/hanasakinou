// FastAPI runs this file with Node 24. Input is validated JSON, never client code.
import { readFileSync } from "node:fs";
import { Encore, LIMIT } from "./physics.ts";

const {sequence, moves, ticks} = JSON.parse(readFileSync(0, "utf8"));
const game = new Encore(sequence);

function replay() {
  if (ticks > LIMIT || moves[0]?.[0] !== 0) return null;
  let cursor = 0;
  for (;;) {
    const next = moves[cursor];
    if (next && next[0] === game.ticks) {
      game.move(next[1]);
      if (game.aim !== next[1] || !game.drop()) return null;
      cursor++;
    }
    if (game.ticks === ticks) break;
    if (game.finished) return null;
    game.step();
  }
  if (cursor !== moves.length) return null;
  return {
    score: game.score, speed: game.firstEncore || null,
    tier: Math.max(...game.seen), album: [...game.seen].reduce((v,n)=> v | (1 << (n-1)), 0),
  };
}
console.log(JSON.stringify(replay()));
