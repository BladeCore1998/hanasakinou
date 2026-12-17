import { Encore, WIDTH, HEIGHT, LINE, radius } from "./physics";

// 按原始九宫格挂饰的玻璃边缘取样，排除相邻格子的光晕。
const centers = [[218,214],[627,210],[1036,211],[216,623],[627,623],[1036,623],[218,1036],[627,1036],[1036,1036]];

export async function downloadCard(game: Encore, atlas: HTMLImageElement, nickname: string) {
  const background = new Image();
  background.src = "/games/encore/village.webp";
  await background.decode();
  const card = document.createElement("canvas");
  card.width = 900;
  card.height = 1200;
  const ctx = card.getContext("2d");
  if (!ctx) throw new Error("无法绘制贺卡");
  ctx.drawImage(background, -510, 0, 1920, 1200);
  ctx.strokeStyle = "#ffe1b2";
  ctx.lineWidth = 3;
  ctx.strokeRect(32,32,836,1136);
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffe6b7";
  ctx.font = "bold 26px Georgia";
  ctx.fillText("✦    CHRISTMAS  ENCORE    ✦",450,133);
  ctx.font = "bold 70px serif";
  ctx.fillText("花咲浓的圣诞返场",450,244);
  const [x,y] = centers[Math.max(1,...game.seen)-1];
  ctx.save();
  ctx.beginPath();
  ctx.arc(450,495,199,0,Math.PI*2);
  ctx.clip();
  ctx.drawImage(atlas,x-200,y-200,400,400,250,295,400,400);
  ctx.restore();
  ctx.stroke();
  ctx.fillStyle = "#352663dc";
  ctx.beginPath();
  ctx.roundRect(100,745,700,320,36);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff5e7";
  ctx.font = "bold 38px sans-serif";
  ctx.fillText(nickname || (game.firstEncore ? "圣诞歌姬返场成功" : "平安夜的舞台"),450,815);
  ctx.font = "bold 88px Georgia";
  ctx.fillStyle = "#ffdc91";
  ctx.fillText(String(game.score),450,924);
  ctx.font = "34px sans-serif";
  ctx.fillStyle = "#fff5e7";
  ctx.fillText("点亮 " + game.lights + " 盏花灯　·　最长 " + game.longest + " 连锁",450,1010);
  const link = document.createElement("a");
  link.href = card.toDataURL("image/png");
  link.download = "花咲浓的圣诞返场-" + game.score + ".png";
  link.click();
}

export function paint(ctx: CanvasRenderingContext2D, game: Encore, atlas: HTMLImageElement, reduced: boolean) {
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  ctx.textAlign = "center";
  ctx.strokeStyle = game.danger ? "#ff627f" : "#ffc2df";
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(0, LINE);
  ctx.lineTo(WIDTH, LINE);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(game.aim, 33);
  const landing = Math.min(HEIGHT, ...game.balls.map(a => {
    const dy = a.r ** 2 - (a.x - game.aim) ** 2;
    return dy >= 0 ? a.y - Math.sqrt(dy) : HEIGHT;
  }));
  ctx.lineTo(game.aim, landing);
  ctx.strokeStyle = "#ffffffbe";
  ctx.stroke();
  ctx.setLineDash([]);

  function ornament(level: number, x: number, y: number, r: number, angle = 0) {
    const [cx, cy] = centers[level - 1];
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, 2 * Math.PI);
    ctx.clip();
    ctx.drawImage(atlas, cx - 200, cy - 200, 400, 400, -r, -r, r * 2, r * 2);
    ctx.restore();
  }
  for (const a of game.balls) ornament(a.level, a.x, a.y, a.r, reduced ? 0 : a.rotation);
  if (game.cooldown <= 0 && !game.finished) ornament(game.current, game.aim, 34, radius(game.current));
  ctx.font = "bold 20px Georgia";
  for (const fx of game.effects) {
    ctx.globalAlpha = 1 - fx.age / 0.72;
    ctx.fillStyle = "#87396d";
    ctx.strokeStyle = "white";
    ctx.lineWidth = 4;
    const y = fx.y - (reduced ? 28 : 18 + fx.age * 65);
    ctx.strokeText("+" + fx.points, fx.x, y);
    ctx.fillText("+" + fx.points, fx.x, y);
    ctx.globalAlpha = 1;
  }
  if (game.danger) {
    ctx.font = "bold 15px sans-serif";
    ctx.fillStyle = "#941d50";
    ctx.fillRect(WIDTH / 2 - 58,LINE+4,116,27);
    ctx.fillStyle = "white";
    ctx.fillText("越线倒计时 " + Math.ceil(3 - game.danger), WIDTH / 2, LINE + 23);
  }
}
