import { test, expect } from "@playwright/test";
import { Encore, HEIGHT, LINE, STEP } from "../games/encore/physics";

function wait(game: Encore, seconds: number) {
  for (let i=0; i<seconds / STEP; i++) game.step();
}

test("三次同位投放产生两次连锁，警戒线只统计落稳的挂饰", () => {
  const game = new Encore([2,1,1]);
  for (let i=0; i<3; i++) {
    game.drop();
    wait(game, 1.2);
  }
  expect(game.balls).toHaveLength(1);
  expect(game.score).toBe(40);
  expect(game.lights).toBe(2);
  expect(game.balls[0].y + game.balls[0].r).toBeCloseTo(HEIGHT);
  expect(game.danger).toBe(0);
});

test("九阶相遇清场，堆叠越线自动结束", () => {
  const top = new Encore([9,9]);
  top.drop();
  wait(top,1);
  top.drop();
  wait(top,1);
  expect(top.score).toBe(2560);
  expect(top.balls).toHaveLength(0);
  const game = new Encore([8,9,8,9]);
  for(let i=0;i<3;i++) {game.drop(); wait(game,1.3);}
  expect(game.balls.some(a=>a.y - a.r < LINE)).toBe(true);
  expect(game.finished).toBe(false);
  wait(game,4);
  expect(game.finished).toBe(true);
});

test("首次投放开始计时，摇铃只生效一次，冷却期不记录投放", () => {
  const game = new Encore([1,2,3]);
  wait(game,3);
  expect(game.ticks).toBe(0);
  game.move(-200);
  expect(game.drop()).toBe(true);
  expect(game.drop()).toBe(false);
  expect(game.moves).toEqual([[0,18]]);
  wait(game,1.2);
  game.shake();
  const vx = game.balls[0].vx;
  game.shake();
  expect(game.balls[0].vx).toBe(vx);
  expect(vx).not.toBe(0);
});

test("长局相同操作可逐帧重放，九阶时间锁定后继续得分", () => {
  const a = new Encore([3,3,3,3]);
  const b = new Encore([3,3,3,3]);
  for(let i=0;i<160&&!a.firstEncore;i++) {
    const focus = a.balls.find(x=>x.level===3);
    a.move(i>=110 ? 50 : focus?.x ?? (35+(i*31)%290));
    a.drop();
    wait(a,1);
  }
  expect(a.firstEncore).toBeGreaterThan(0);
  const first = a.firstEncore;
  const score = a.score;
  for(let i=0;i<6;i++) {a.move(50);a.drop();wait(a,1);}
  expect(a.score).toBeGreaterThan(score);
  expect(a.firstEncore).toBe(first);
  for(const [tick,x] of a.moves) {
    while(b.ticks<tick && !b.finished) b.step();
    b.move(x); b.drop();
  }
  while(b.ticks<a.ticks && !b.finished) b.step();
  expect(b.balls).toEqual(a.balls);
  expect(b.score).toBe(a.score);
  expect(b.firstEncore).toBe(first);
});
