export const WIDTH = 360;
export const HEIGHT = 436;
export const LINE = 76;
export const STEP = 1 / 120;
export const LIMIT = 15 * 60 * 120;
export type Move = [tick: number, x: number];
const sizes = [0, 10, 12, 15, 18, 22, 26, 31, 37, 44];
export const radius = (level: number) => WIDTH * sizes[level] / 200;

type Ball = {
  x: number; y: number; vx: number; vy: number; level: number; r: number;
  age: number; touched: boolean; rotation: number;
};

function ball(x: number, y: number, level: number): Ball {
  return { x, y, r: radius(level), level, vx: 0, vy: 0, age: 0, touched: false, rotation: 0 };
}

export class Encore {
  balls: Ball[] = [];
  effects: { x: number; y: number; age: number; points: number }[] = [];
  score = 0;
  lights = 0;
  chain = 0;
  index = 0;
  aim = WIDTH / 2;
  cooldown = 0;
  danger = 0;
  finished = false;
  seen = new Set<number>();
  readonly sequence: number[];
  moves: Move[] = [];
  ticks = 0;
  firstEncore = 0;
  longest = 0;
  shaken = false;
  constructor(sequence: number[]) { this.sequence = sequence; }

  get current() { return this.sequence[this.index % this.sequence.length]; }
  get next() { return this.sequence[(this.index + 1) % this.sequence.length]; }

  move(x: number) {
    const r = radius(this.current);
    this.aim = Math.max(Math.ceil(r), Math.min(Math.floor(WIDTH - r), Math.round(x)));
  }

  drop() {
    if (this.finished || this.cooldown > 0) return false;
    this.moves.push([this.ticks, this.aim]);
    this.balls.push(ball(this.aim, 34, this.current));
    this.seen.add(this.current);
    this.index++;
    this.move(this.aim);
    this.chain = 0;
    this.cooldown = 0.43;
    return true;
  }

  // 只有练习模式可以调用，挑战重放没有摇铃指令。
  shake() {
    if (this.shaken || !this.index || this.finished) return;
    this.shaken = true;
    this.balls.forEach((a,i) => {
      a.vx += i % 2 ? -155 : 155;
      a.vy -= 180;
    });
  }

  private merge(i: number, j: number) {
    const a = this.balls[i], b = this.balls[j];
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    const level = a.level + 1;
    const points = 10 * 2 ** (a.level - 1) * (1 + Math.min(3, this.chain++) / 2);
    this.score += points;
    this.longest = Math.max(this.longest, this.chain);
    if (level === 9 && !this.firstEncore) this.firstEncore = this.ticks;
    this.effects.push({ x, y, points, age: 0 });
    this.balls.splice(j, 1);
    if (level === 10) {
      this.balls.splice(i, 1);
      return;
    }
    this.lights = Math.max(this.lights, level - 1);
    this.seen.add(level);
    this.balls[i] = ball(x, y, level);
  }

  step() {
    if (this.finished || !this.index) return;
    this.ticks++;
    this.cooldown = Math.max(0, this.cooldown - STEP);
    this.effects = this.effects.filter(fx => (fx.age += STEP) < 0.72);
    for (const a of this.balls) {
      a.age += STEP;
      a.vy += 1020 * STEP;
      a.vx *= 0.997;
      a.x += a.vx * STEP;
      a.y += a.vy * STEP;
      a.rotation = Math.max(-0.45, Math.min(0.45, a.rotation + a.vx * STEP / a.r * 0.35));
    }

    // 固定步长和多次位置修正，稳定堆叠。碰撞时按圆面积分配冲量。
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 0; i < this.balls.length; i++) {
        const a = this.balls[i];
        if (a.x < a.r || a.x > WIDTH - a.r) {
          a.x = Math.max(a.r, Math.min(WIDTH - a.r, a.x));
          a.vx *= -0.22;
        }
        if (a.y + a.r >= HEIGHT) {
          a.touched = true;
          a.y = HEIGHT - a.r;
          a.vx *= 0.94;
          a.vy = a.vy > 35 ? -a.vy * 0.16 : Math.min(a.vy, 0);
        }
        for (let j = i + 1; j < this.balls.length; j++) {
          const b = this.balls[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          const distance2 = dx * dx + dy * dy;
          if (distance2 > (a.r + b.r) ** 2) continue;
          if (a.level === b.level) {
            this.merge(i, j);
            i--;
            break;
          }
          a.touched = b.touched = true;
          const d = Math.sqrt(distance2);
          const nx = d ? dx / d : 1, ny = d ? dy / d : 0;
          const overlap = a.r + b.r - d;
          const share = b.r ** 2 / (a.r ** 2 + b.r ** 2);
          a.x -= nx * overlap * share;
          a.y -= ny * overlap * share;
          b.x += nx * overlap * (1 - share);
          b.y += ny * overlap * (1 - share);
          const v = Math.min(0, (b.vx - a.vx) * nx + (b.vy - a.vy) * ny);
          const impulse = v * (v < -50 ? 1.14 : 1);
          a.vx += nx * impulse * share;
          a.vy += ny * impulse * share;
          b.vx -= nx * impulse * (1 - share);
          b.vy -= ny * impulse * (1 - share);
        }
      }
    }
    const over = this.balls.some(a =>
      a.touched && a.age > 0.5 && a.y - a.r < LINE && Math.abs(a.vy) < 35);
    this.danger = over ? this.danger + STEP : 0;
    if (this.danger >= 3 || this.ticks >= LIMIT || (this.index >= 1024 && this.cooldown <= 0)) this.finished = true;
  }
}
