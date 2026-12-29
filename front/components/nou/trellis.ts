import type { Song } from "@/services/api";

// 首页的紫藤架：歌名竖着垂下来，绕开人物，可以翻页、点歌、浇水抽歌。
// 花串的位置和摆动由这里直接写进 DOM，不经过 React 渲染。

/** cut 是歌名收短到第几档，见 LIMITS */
type Spec = { song: Song; cut: number; x: number; size: number; stem: number };
type Strand = Spec & { el: HTMLButtonElement; bottom: number; sway: number; speed: number };
type Sheet = { el: HTMLElement; shade: HTMLElement; strands: Strand[] };

export type Trellis = { hang: (songs: Song[]) => void; stop: () => void };

/** 人物每一列最上面的位置（0 是图顶，1 是图底，共 64 列），歌名按它绕开人物。
 *  平时从图片的透明部分现算，换了立绘不用改；算不了的时候用这一份。 */
const SKY = [
  0.891, 0.859, 0.837, 0.826, 0.772, 0.75, 0.739, 0.804, 0.804, 0.815, 0.728, 0.652, 0.641, 0.63, 0.674, 0.663,
  0.652, 0.63, 0.63, 0.63, 0.587, 0.348, 0.337, 0.326, 0.337, 0.37, 0.348, 0.359, 0.37, 0.391, 0.413, 0.359,
  0.196, 0.185, 0.141, 0.022, 0.011, 0, 0, 0.011, 0.043, 0.054, 0.054, 0.065, 0.076, 0.087, 0.109, 0.12,
  0.12, 0.163, 0.196, 0.272, 0.293, 0.315, 0.402, 0.402, 0.413, 0.413, 0.446, 0.467, 0.446, 0.467, 0.924, 0.957,
];

function skyline(img: HTMLImageElement) {
  try {
    const w = SKY.length * 2;
    const h = Math.round((w * img.naturalHeight) / img.naturalWidth);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    const alpha = (x: number, y: number) => data[(y * w + x) * 4 + 3];
    return SKY.map((_, column) => {
      for (let y = 0; y < h; y++) {
        if (Math.max(alpha(column * 2, y), alpha(column * 2 + 1, y)) > 110) return y / h;
      }
      return 1;
    });
  } catch {
    return SKY;
  }
}

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));
const clamp = (min: number, value: number, max: number) => Math.max(min, Math.min(max, value));
const isLatin = (text: string) => /^[\x20-\x7e…]+$/.test(text);
/** 歌名和歌手最多挂几个字，两个字母算一个字。哪里都挂不下的收短一档再试，点歌的吊牌上有全名。 */
const LIMITS = [[10, 6], [7, 4], [5, 3]];
function clip(text: string, limit: number) {
  const chars = [...text];
  let width = 0;
  const end = chars.findIndex(c => (width += isLatin(c) ? 0.5 : 1) > limit);
  return end < 0 ? text : chars.slice(0, end).join("").trimEnd() + "…";
}
const titleOf = (song: Song, cut: number) => clip(song.title, LIMITS[cut][0]);
const artistOf = ({ artist }: Song, cut: number) => clip(artist.split(/\s*[/&(（]/)[0].trim() || artist, LIMITS[cut][1]);
const requestLine = (song: Song) => "点歌 " + song.title + " - " + song.artist;
const sameSongs = (a: Song[], b: Song[]) => a.length === b.length
  && a.every((song, i) => song.id === b[i].id && song.title === b[i].title && song.artist === b[i].artist);

/** 固定种子的随机数：同一天看到的是同一架花 */
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 北京时间的第几天 */
const today = () => Math.floor((Date.now() + 8 * 3600e3) / 864e5);

// ---------- 一串歌名的尺寸 ----------
const taper = (count: number, index: number) =>
  count < 2 ? 1 : 1 - (count < 3 ? 0.14 : 0.36) * Math.pow(index / (count - 1), 0.9);
const artistSize = (size: number) => clamp(13, size * 0.38, 20);
/** 一个字占几个字宽 */
const advance = (c: string) => !isLatin(c) ? 1 : /[A-Z…]/.test(c) ? 0.75 : c === " " ? 0.27 : 0.6;
const widthOf = (text: string) => [...text].reduce((sum, c) => sum + advance(c), 0);

/** 一串歌名（不算花梗）有多长 */
function lengthOf(song: Song, cut: number, size: number) {
  const text = titleOf(song, cut), chars = [...text];
  const title = isLatin(text)
    ? size * 0.8 * widthOf(text)
    : chars.reduce((sum, _, i) => sum + size * taper(chars.length, i) * 1.06, 0);
  const artist = artistOf(song, cut); // 字距 0.06em
  return title + size * 0.3 + (widthOf(artist) + artist.length * 0.07) * artistSize(size);
}

function makeStrand(spec: Spec, delay: number): Strand {
  const { song, cut, x, size, stem } = spec;
  const total = stem + lengthOf(song, cut, size);
  /** 越靠下摆得越开 */
  const reach = (y: number) => Math.pow(y / total, 1.5).toFixed(3);
  const el = document.createElement("button");
  el.type = "button";
  el.className = "nou-strand";
  el.tabIndex = -1;
  el.setAttribute("aria-label", "点歌 " + song.title + "，" + song.artist);
  el.style.cssText = `left:${x.toFixed(1)}px;--stem:${stem.toFixed(1)}px;--fs:${size.toFixed(1)}px;`
    + `--bend:${((-57.3 * Math.pow(stem / total, 1.5)) / stem).toFixed(3)};--delay:${delay}ms`;
  const add = (tag: "span" | "small", text: string, px: number, y: number, weight?: number) => {
    const part = document.createElement(tag);
    part.textContent = text;
    part.style.cssText = `font-size:${px.toFixed(1)}px;--k:${reach(y)}` + (weight ? ";font-weight:" + weight : "");
    el.append(part);
  };
  const text = titleOf(song, cut), chars = [...text];
  if (isLatin(text)) add("span", text, size * 0.8, stem + size);
  else {
    let y = stem;
    chars.forEach((c, i) => {
      const px = size * taper(chars.length, i);
      add("span", c, px, y, Math.round(900 - (300 * i) / Math.max(4, chars.length)));
      y += px * 1.06;
    });
  }
  add("small", artistOf(song, cut), artistSize(size), total * 0.92);
  return { ...spec, el, bottom: total, sway: 0, speed: 0 };
}

export function mountTrellis(hero: HTMLElement, openSongs: () => void): Trellis {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => hero.querySelector<T>(selector)!;
  const layer = $(".nou-strands"), back = $(".nou-back"), rain = $(".nou-rain"), soil = $(".nou-soil");
  const figure = $<HTMLImageElement>(".nou-figure");
  const tag = $(".nou-tag"), tagText = $(".nou-tag strong"), copyButton = $<HTMLButtonElement>(".nou-copy"), copied = $(".nou-copied");
  const turner = $(".nou-turn"), count = $(".nou-turn b"), told = $(".nou-turn .nou-sr"), nextButton = $<HTMLButtonElement>(".nou-next");
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  let alive = true, received = 0, frame = 0, builtWidth = 0, picked = "", pouring = false;
  let songs: Song[] = [], sky = SKY;
  // 所有歌分成几架，每架挂十来串。pages 只记位置，翻到哪架才挂哪架。
  let pages: Spec[][] = [], page = 0, sheet: Sheet | null = null, leaving: Sheet[] = [];

  const stops: (() => void)[] = [() => { alive = false; }, () => cancelAnimationFrame(frame)];
  function on<K extends keyof HTMLElementEventMap>(target: HTMLElement | Document, type: K,
    listener: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, listener as EventListener, options);
    stops.push(() => target.removeEventListener(type, listener as EventListener, options));
  }

  // ---------- 排版 ----------
  /** 每天洗一次牌。长、中、短歌名均匀错开，每一架都有长有短。 */
  function shuffled(rand: () => number) {
    const kind = ({ title }: Song) => ([...title].length > 5 ? 0 : [...title].length > 3 ? 1 : 2);
    const total = [0, 0, 0], seen = [0, 0, 0];
    for (const song of songs) total[kind(song)]++;
    return songs
      .map(song => ({ song, order: rand() })).sort((a, b) => a.order - b.order)
      .map(({ song }) => ({ song, order: (seen[kind(song)]++ + 0.2 + rand() * 0.6) / total[kind(song)] }))
      .sort((a, b) => a.order - b.order)
      .map(({ song }) => song);
  }

  /** 把整张歌单排成一架一架：从左挂到右，长度绕开人物，每首都挂到。 */
  function plan() {
    const box = hero.getBoundingClientRect(), body = figure.getBoundingClientRect();
    const width = box.width, floor = soil.getBoundingClientRect().top - box.top;
    const narrow = width < 700, base = narrow ? 26 : clamp(30, width * 0.0245, 42);
    const rand = seeded(today() * 7919 + 11), all = shuffled(rand);
    /** 这一段横向位置往下最多能挂多长 */
    const roomAt = (from: number, to: number) => {
      let y = floor;
      for (let x = from; x <= to; x += 6) {
        const u = (x + box.left - body.left) / body.width;
        if (u >= 0 && u < 1) y = Math.min(y, body.top - box.top + sky[Math.floor(u * sky.length)] * body.height);
      }
      return Math.min(y - (narrow ? 12 : 22), floor * 0.8);
    };
    const slotOf = (size: number) => Math.max(size * 1.18, narrow ? 46 : 44);
    const waiting = [...all]; // 还没挂上去的歌
    let short = 0; // 剩下的歌收短到第几档
    builtWidth = width;
    pages = [];
    while (waiting.length && short < LIMITS.length) {
      const specs: Spec[] = [];
      let x = narrow ? 6 : 20;
      while (x < width - base) {
        // 最后一架挂不满时，从头接着挂
        const pool = waiting.length ? waiting : all.filter(song => !specs.some(spec => spec.song === song));
        const cut = waiting.length ? short : 0;
        const guess = roomAt(x, x + base * 1.2);
        const ideal = base * (guess > base * 11 ? 1.18 + rand() * 0.42 : guess > base * 6.5 ? 0.92 + rand() * 0.3 : 0.76 + rand() * 0.2);
        const lead = 14 + rand() * rand() * Math.min(guess * 0.34, narrow ? 60 : 150);
        const want = guess * (0.7 + rand() * 0.3) - lead;
        // 长歌名用正常字号，短歌名在空处放大，尽量把这一格挂满
        const wishes = pool
          .slice(0, narrow ? 13 : 26)
          .map((song, i) => {
            const size = clamp(base * 0.76, (want / lengthOf(song, cut, ideal)) * ideal, Math.max(ideal, base * 1.6));
            const miss = Math.abs(want - lengthOf(song, cut, size)) / want + 0.3 * Math.abs(Math.log(size / ideal)) + i * 0.015;
            return { song, size, miss };
          })
          .sort((a, b) => a.miss - b.miss);
        let step = base * 0.6;
        for (const wish of wishes) {
          const { song } = wish, room = roomAt(x, x + slotOf(wish.size));
          const size = Math.min(wish.size, (wish.size * (room - 14)) / lengthOf(song, cut, wish.size)), slot = slotOf(size);
          if (size < base * 0.7 || x + slot > width - (narrow ? 4 : 14)) continue;
          specs.push({ song, cut, x: x + slot / 2, size, stem: clamp(14, lead, Math.max(14, room - lengthOf(song, cut, size))) });
          if (waiting.length) waiting.splice(waiting.indexOf(song), 1);
          step = slot + (narrow ? 2 : 4) + rand() * (narrow ? 2 : 10);
          break;
        }
        x += step;
      }
      if (specs.length) pages.push(specs);
      else short++;
    }
  }

  /** 后面一层只是花影，从两串之间露出来，不能点。 */
  function shadows(strands: Strand[]) {
    const narrow = builtWidth < 700, rand = seeded(today() * 31 + page * 977 + 5), el = document.createElement("div");
    for (let i = 0; i < strands.length; i += 2) {
      const strand = strands[i], x = strand.x + (strands[i + 1] ? strands[i + 1].x - strand.x : strand.size) / 2;
      const shade = document.createElement("i"), size = (narrow ? 14 : 18) + Math.round(rand() * 8);
      shade.dataset.title = titleOf(songs[Math.floor(rand() * songs.length)], 0);
      shade.style.cssText = `left:${(x - size / 2).toFixed(0)}px;padding-top:${(20 + rand() * soil.offsetTop * 0.42).toFixed(0)}px;font-size:${size}px`;
      el.append(shade);
    }
    return el;
  }

  /** 挂上第 page 架 */
  function open(delay: (spec: Spec) => number): Sheet {
    const strands = pages[page].map(spec => makeStrand(spec, Math.round(delay(spec))));
    const el = document.createElement("div"), shade = shadows(strands);
    strands[0].el.tabIndex = 0;
    el.append(...strands.map(strand => strand.el));
    layer.append(el);
    back.append(shade);
    count.textContent = page + 1 + "/" + pages.length;
    told.textContent = `第 ${page + 1} 架，共 ${pages.length} 架`;
    return { el, shade, strands };
  }

  function build() {
    const first = pages[page]?.[0]?.song.id;
    plan();
    layer.replaceChildren();
    back.replaceChildren();
    leaving = [];
    sheet = null;
    turner.hidden = pages.length < 2;
    if (!pages.length) return;
    page = Math.max(0, pages.findIndex(specs => specs.some(spec => spec.song.id === first)));
    sheet = open(() => Math.random() * 420);
    mark();
    hero.dataset.ready = "";
  }

  // ---------- 风 ----------
  // 指针划过、浇水、翻页时让花串摆一下，停稳就不再计算。
  const hanging = () => [...leaving, ...(sheet ? [sheet] : [])].flatMap(one => one.strands);
  function tick() {
    let moving = false;
    for (const strand of hanging()) {
      strand.speed = (strand.speed - strand.sway * 0.055) * 0.93;
      strand.sway += strand.speed;
      if (Math.abs(strand.sway) + Math.abs(strand.speed) > 0.06) moving = true;
      else strand.sway = strand.speed = 0;
      strand.el.style.setProperty("--s", strand.sway.toFixed(2));
    }
    frame = moving && alive ? requestAnimationFrame(tick) : 0;
  }
  function blow(force: (strand: Strand) => number) {
    if (still.matches || !alive) return;
    for (const strand of hanging()) strand.speed = clamp(-7, strand.speed + force(strand), 7);
    if (!frame) frame = requestAnimationFrame(tick);
  }
  let last = { x: 0, at: 0 };
  on(hero, "pointermove", event => {
    const box = hero.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    const dx = event.timeStamp - last.at < 120 ? event.clientX - last.x : 0;
    last = { x: event.clientX, at: event.timeStamp };
    if (dx) blow(strand => Math.abs(strand.x - x) < 46 && y < strand.bottom + 30 ? dx * 0.09 * (1 - Math.abs(strand.x - x) / 60) : 0);
  });

  // ---------- 翻到别的架 ----------
  function drop(one: Sheet) {
    one.el.remove();
    one.shade.remove();
    leaving = leaving.filter(other => other !== one);
  }
  function putAway(one: Sheet) {
    one.el.inert = true;
    leaving.push(one);
  }
  /** 沿着花架走一段：1 往后翻，-1 往前翻，翻到头接着从另一头来。 */
  function turn(dir: 1 | -1, focus = false) {
    if (!sheet || pages.length < 2 || pouring) return;
    const old = sheet;
    hideTag();
    page = (page + dir + pages.length) % pages.length;
    sheet = open(() => 0);
    sheet.el.dataset.slid = "";
    if (focus) sheet.strands[dir > 0 ? 0 : sheet.strands.length - 1].el.focus({ preventScroll: true });
    if (still.matches) return drop(old);
    putAway(old);
    const travel = dir * builtWidth, from = new DOMMatrix(getComputedStyle(old.el).transform).m41;
    const slide = (el: Element, start: number, end: number, more: Keyframe = {}) =>
      el.animate([{ transform: `translateX(${start}px)`, ...more }, { transform: `translateX(${end}px)` }],
        { duration: 680, easing: "cubic-bezier(.3,.75,.2,1)", fill: "both" });
    const arrive = slide(sheet.el, from + travel, 0);
    arrive.onfinish = () => arrive.cancel();
    slide(old.el, from, -travel).onfinish = () => drop(old);
    slide(sheet.shade, travel * 0.35, 0, { opacity: 0 });
    old.shade.animate({ opacity: 0, transform: `translateX(${-travel * 0.35}px)` }, { duration: 420, fill: "forwards" });
    // 架子一动，花串下端慢半拍，停下时再荡回来
    blow(() => dir * (3 + Math.random() * 1.8));
    setTimeout(() => blow(() => -dir * (1.6 + Math.random())), 360);
  }
  on($(".nou-prev"), "click", () => turn(-1));
  on(nextButton, "click", () => turn(1));

  // 手指左右滑
  let touch: { x: number; y: number } | null = null;
  on(hero, "pointerdown", event => {
    const onControls = (event.target as HTMLElement).closest(".nou-tag, .nou-soil");
    touch = event.pointerType !== "mouse" && !onControls ? { x: event.clientX, y: event.clientY } : null;
  });
  on(hero, "pointerup", event => {
    if (!touch) return;
    const dx = event.clientX - touch.x, dy = event.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.4) turn(dx < 0 ? 1 : -1);
  });
  on(hero, "pointercancel", () => { touch = null; });

  // 键盘左右键：用 Tab 选到某一串时先在这一架里走，走到头再翻，其他时候直接翻。
  let tabbed = false;
  on(document, "pointerdown", () => { tabbed = false; }, { capture: true });
  on(document, "keydown", event => {
    if (event.key === "Tab") tabbed = true;
    const dir = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const focused = document.activeElement as HTMLElement | null;
    if (!dir || !sheet || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (focused?.closest("input, textarea, select, [contenteditable]") || soil.getBoundingClientRect().bottom < 140) return;
    event.preventDefault();
    const index = sheet.strands.findIndex(strand => strand.el === focused), next = sheet.strands[index + dir];
    if (index < 0 || !tabbed) turn(dir, index >= 0);
    else if (!next) turn(dir, true);
    else {
      focused!.tabIndex = -1;
      next.el.tabIndex = 0;
      next.el.focus();
    }
  });

  // ---------- 点歌 ----------
  function mark() {
    for (const strand of sheet?.strands ?? []) strand.el.toggleAttribute("data-picked", strand.song.id === picked);
  }
  function hideTag() {
    if (tag.contains(document.activeElement)) nextButton.focus({ preventScroll: true });
    tag.hidden = true;
    picked = "";
    mark();
  }
  function show(song: Song) {
    picked = song.id;
    mark();
    tagText.textContent = requestLine(song);
    copied.textContent = "";
    copyButton.textContent = "复制点歌";
    tag.hidden = false;
    // 吊牌的线从两串歌名之间穿过去
    const left = tag.offsetLeft, middle = left + tag.offsetWidth / 2, strands = sheet?.strands ?? [];
    let at = middle, near = Infinity;
    strands.slice(1).forEach((strand, i) => {
      const gap = (strands[i].x + strand.x) / 2;
      if (gap > left + 40 && gap < left + tag.offsetWidth - 60 && Math.abs(gap - middle) < near) {
        near = Math.abs(gap - middle);
        at = gap;
      }
    });
    tag.style.setProperty("--at", (at - left).toFixed(0) + "px");
    // 换歌时让吊牌重新落一次
    tag.style.animation = "none";
    void tag.offsetWidth;
    tag.style.animation = "";
  }
  on(layer, "click", event => {
    const button = (event.target as HTMLElement).closest("button");
    const strand = sheet?.strands.find(one => one.el === button);
    if (!strand) return;
    show(strand.song);
    blow(one => (one === strand ? 4 : 0));
  });
  on($(".nou-close"), "click", hideTag);
  on(copyButton, "click", async () => {
    try {
      await navigator.clipboard.writeText(tagText.textContent ?? "");
      copyButton.textContent = "已复制";
      copied.textContent = "去直播间发弹幕吧。";
    } catch {
      copied.textContent = "请长按或选中文字复制";
    }
  });

  // ---------- 浇水点歌 ----------
  /** 一朵小花浓飘过来下雨：粉丝给小树浇水 */
  function pour() {
    const drops = Array.from({ length: 30 }, (_, i) => {
      const bead = document.createElement("i"), at = i / 30;
      if (i % 4 === 0) bead.className = "petal";
      bead.style.cssText = `left:${(6 + at * 88 + Math.random() * 5).toFixed(1)}%;--fall:${(34 + Math.random() * 40).toFixed(0)}cqh;`
        + `animation-delay:${Math.round(120 + at * 900 + Math.random() * 90)}ms`;
      return bead;
    });
    rain.querySelector("div")!.replaceChildren(...drops);
    delete rain.dataset.on;
    void rain.offsetWidth;
    rain.dataset.on = "";
  }
  async function water() {
    if (pouring) return;
    if (!sheet) return openSongs();
    pouring = true;
    const hung = [...new Set(pages.flat().map(spec => spec.song))];
    const others = hung.length > 1 ? hung.filter(song => song.id !== picked) : hung;
    const song = others[Math.floor(Math.random() * others.length)];
    const has = (specs: Spec[]) => specs.some(spec => spec.song.id === song.id);
    const target = has(pages[page]) ? page : pages.findIndex(has);
    /** 云从左往右飘，走到 x 这里是什么时候 */
    const passes = (x: number) => 170 + (x / builtWidth) * 900;
    let landed = 1050;
    if (!still.matches) pour();
    if (target === page) {
      for (const strand of sheet.strands) {
        setTimeout(() => blow(one => (one === strand ? (Math.random() - 0.5) * 9 : 0)), passes(strand.x));
      }
    } else {
      // 这首在别的架上：云飘到哪里，哪里的旧花串收上去，新的长出来
      const old = sheet;
      hideTag();
      page = target;
      sheet = open(spec => passes(spec.x) + 190);
      if (still.matches) drop(old);
      else {
        putAway(old);
        for (const strand of old.strands) {
          strand.el.style.animationDelay = Math.round(passes(strand.x)) + "ms";
          strand.el.dataset.leaving = "";
        }
        old.shade.animate({ opacity: 0 }, { duration: 900, fill: "forwards" });
        sheet.shade.animate({ opacity: [0, 1] }, { duration: 900, delay: 300, fill: "backwards" });
        setTimeout(() => drop(old), 1500);
        landed = Math.max(1050, passes(sheet.strands.find(strand => strand.song.id === song.id)!.x) + 190 + 480);
      }
    }
    if (!still.matches) await wait(landed);
    pouring = false;
    if (alive) show(song);
  }
  hero.querySelectorAll<HTMLButtonElement>(".nou-water").forEach(button => on(button, "click", () => void water()));

  let timer = 0;
  const resized = new ResizeObserver(() => {
    if (!songs.length || Math.abs(hero.getBoundingClientRect().width - builtWidth) < 2) return;
    clearTimeout(timer);
    timer = window.setTimeout(build, 160);
  });
  resized.observe(hero);
  stops.push(() => resized.disconnect(), () => clearTimeout(timer));

  return {
    /** 歌单读到以后挂上。每分钟会再读一次，没有变化就不动。 */
    async hang(list) {
      const turnTo = ++received;
      // 等立绘和字体，网慢时最多等一秒半，先把歌名挂上
      await Promise.race([Promise.all([figure.complete || figure.decode().catch(() => null), document.fonts.ready]), wait(1500)]);
      if (!alive || turnTo !== received || (sheet && sameSongs(songs, list))) return;
      const first = !sheet;
      songs = list;
      if (figure.naturalWidth) sky = skyline(figure);
      build();
      if (first && !still.matches) setTimeout(() => blow(() => 1.6 + Math.random() * 2), 900);
    },
    stop() {
      for (const stop of stops) stop();
    },
  };
}
