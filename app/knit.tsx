"use client";

import { useEffect, useRef } from "react";
import { segmentCharacters } from "./tree-data";

type KnitProps = {
  text: string;
  color: string;
  animate?: boolean;
  className?: string;
};

type Stitch = { x: number; y: number };
type Glyph = { width: number; stitches: Stitch[]; edges: ([number, number] | undefined)[] };
type Letter = Glyph & { text: string; index: number };
type Line = { letters: Letter[]; width: number };
type Thread = [number, number, number];
type Point = { x: number; y: number };
type Yarn = { from: Point; to: Point; thread: Thread };
type TimedYarn = Yarn & { start: number; duration: number; persistent: boolean };
type NeedleSweep = { points: Point[]; thread: Thread; start: number; duration: number };

const faceName = "Knit Lettering";
const sampleScale = 4;
const glyphSize = 24;
const glyphHeight = 28;
const lineHeight = 30;
const letterBeats = [130, 122, 140];
const wordBeat = 168;
const punctuationBeat = 190;
const entryDuration = 90;
const bridgeDuration = 44;
const strikeInterval = 24;
const strikeSettle = 27;
const ivory: Thread = [248, 226, 192];
const vintageThreads: Thread[] = [
  [209, 109, 87], [221, 123, 83], [229, 148, 81], [220, 128, 99],
  [199, 103, 130], [193, 139, 172], [217, 144, 151], [213, 127, 106],
  [232, 161, 94], [234, 174, 93], [210, 116, 93], [180, 98, 122],
  [195, 129, 161], [209, 116, 127],
];
const mixedThreads: Thread[] = [ivory, [231, 155, 162], [156, 190, 175], [167, 196, 223], [205, 174, 221]];
const pastelThreads: Thread[] = [[247, 183, 198], [240, 212, 171], [182, 205, 225], [200, 172, 228]];

const glyphCache = new Map<string, Glyph>();
let fontPromise: Promise<boolean> | undefined;

function loadLetteringFace() {
  fontPromise ??= new FontFace(faceName, 'url("/fonts/knit-pixel.woff2")', { weight: "700" })
    .load()
    .then((face) => {
      document.fonts.add(face);
      return true;
    })
    .catch(() => false);
  return fontPromise;
}

function glyphMask(text: string, mask: HTMLCanvasElement, font: string): Glyph {
  const key = `${font}:${text}`;
  const cached = glyphCache.get(key);
  if (cached) return cached;

  const context = mask.getContext("2d", { willReadFrequently: true })!;
  context.font = font;
  const metrics = context.measureText(text);
  const advance = metrics.width / sampleScale;
  const inset = Math.max(0, Math.ceil(metrics.actualBoundingBoxLeft / sampleScale));
  const width = Math.ceil(Math.max(advance, metrics.actualBoundingBoxRight / sampleScale) + inset);
  const glyph: Glyph = { width: width + 1, stitches: [], edges: [] };
  if (!text.trim() || width === 0) return glyph;

  mask.width = width * sampleScale;
  mask.height = glyphHeight * sampleScale;
  context.font = font;
  context.fillText(text, inset * sampleScale, glyphSize * sampleScale);
  const data = context.getImageData(0, 0, mask.width, mask.height).data;
  for (let y = 0; y < glyphHeight; y++) {
    for (let x = 0; x < width; x++) {
      let coverage = 0;
      for (let row = 0; row < sampleScale; row++) {
        for (let column = 0; column < sampleScale; column++) {
          const pixel = (y * sampleScale + row) * mask.width + x * sampleScale + column;
          coverage += data[pixel * 4 + 3];
        }
      }
      if (coverage < 0.42 * 255 * sampleScale ** 2) continue;
      glyph.stitches.push({ x, y });
      glyph.edges[y] = [glyph.edges[y]?.[0] ?? x, x];
    }
  }
  if (glyphCache.size >= 512) glyphCache.clear();
  glyphCache.set(key, glyph);
  return glyph;
}

function layoutLines(letters: Letter[], width: number) {
  const lines: Line[] = [];
  let line: Line = { letters: [], width: 0 };
  let spaces: Letter[] = [];
  let word: Letter[] = [];

  function nextLine() {
    lines.push(line);
    line = { letters: [], width: 0 };
  }

  function append(letter: Letter) {
    if (line.width && line.width + letter.width > width) nextLine();
    line.letters.push(letter);
    line.width += letter.width;
  }

  function appendWord() {
    if (!word.length) return;
    const wordWidth = word.reduce((sum, letter) => sum + letter.width, 0);
    const spaceWidth = spaces.reduce((sum, letter) => sum + letter.width, 0);
    if (line.width && wordWidth <= width && line.width + spaceWidth + wordWidth > width) nextLine();
    if (line.width) spaces.forEach(append);
    word.forEach(append);
    spaces = [];
    word = [];
  }

  for (const letter of letters) {
    if (letter.text.trim()) {
      word.push(letter);
    } else {
      appendWord();
      if (/[\r\n]/.test(letter.text)) {
        nextLine();
        spaces = [];
      } else {
        spaces.push(letter);
      }
    }
  }
  appendWord();
  lines.push(line);
  return lines;
}

function mixThread(from: Thread, to: Thread, amount: number): Thread {
  return [
    Math.round(from[0] + (to[0] - from[0]) * amount),
    Math.round(from[1] + (to[1] - from[1]) * amount),
    Math.round(from[2] + (to[2] - from[2]) * amount),
  ];
}

function threadPalette(color: string): Thread[] {
  if (color === "vintage") return vintageThreads;
  if (color === "multi") return mixedThreads;
  if (color === "pastel") {
    return Array.from({ length: 25 }, (_, index) => {
      const stop = (index / 24) * (pastelThreads.length - 1);
      const start = Math.min(pastelThreads.length - 2, Math.floor(stop));
      return mixThread(pastelThreads[start], pastelThreads[start + 1], stop - start);
    });
  }
  if (!/^#[\da-f]{6}$/i.test(color)) return [ivory];
  return [[1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16)) as Thread];
}

function vintageThreadIndex(row: number, y: number) {
  return (Math.floor(y / 2) + row * 3) % vintageThreads.length;
}

function threadIndex(color: string, paletteLength: number, letter: Letter, row: number, x: number, y: number, total: number) {
  if (color === "vintage") return vintageThreadIndex(row, y);
  if (color === "multi") return (letter.index + Math.floor((x + 2 * y) / 5)) % paletteLength;
  if (color === "pastel") return Math.min(paletteLength - 1, Math.floor((letter.index + x / letter.width) / total * paletteLength));
  return 0;
}

const tieRows = Array.from({ length: glyphHeight }, (_, row) => row)
  .sort((a, b) => Math.abs(a - 15) - Math.abs(b - 15));

function carriedThread(
  previous: { letter: Letter; left: number },
  letter: Letter,
  left: number,
  row: number,
  pitch: number,
) {
  // Favor a horizontal float. Punctuation can sit above or below the shared row.
  const common = tieRows.find((y) => previous.letter.edges[y] && letter.edges[y]);
  const fromY = common ?? tieRows.find((y) => previous.letter.edges[y])!;
  const toY = common ?? tieRows.find((y) => letter.edges[y])!;
  const fromX = previous.letter.edges[fromY]![1];
  const toX = letter.edges[toY]![0];
  return {
    from: { x: previous.left + (fromX + 0.66) * pitch, y: (row * lineHeight + fromY + 0.58) * pitch },
    to: { x: left + (toX + 0.34) * pitch, y: (row * lineHeight + toY + 0.58) * pitch },
    toX,
    toY,
  };
}

function lerpPoint(from: Point, to: Point, amount: number): Point {
  return { x: from.x + (to.x - from.x) * amount, y: from.y + (to.y - from.y) * amount };
}

function paintYarn(context: CanvasRenderingContext2D, yarn: Yarn, pitch: number, progress: number) {
  const { from, to, thread } = yarn;
  const control = lerpPoint(from, to, 0.5);
  control.y += Math.min(pitch * 3.4, Math.hypot(to.x - from.x, to.y - from.y) / 2);
  const partialControl = lerpPoint(from, control, progress);
  const tip = lerpPoint(partialControl, lerpPoint(control, to, progress), progress);
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.quadraticCurveTo(partialControl.x, partialControl.y, tip.x, tip.y);
  context.lineCap = "round";
  context.lineWidth = Math.max(0.72, pitch * 0.33);
  const yarnColor = mixThread(thread, ivory, 0.19);
  context.strokeStyle = `rgb(${yarnColor.join(" ")})`;
  context.globalAlpha = 0.8;
  context.stroke();
  return { tip, direction: partialControl };
}

function paintNeedle(context: CanvasRenderingContext2D, tip: Point, direction: Point, pitch: number) {
  const angle = Math.atan2(tip.y - direction.y, tip.x - direction.x) - 0.31;
  const length = Math.max(4.4, pitch * 3.1);
  const end = { x: tip.x - Math.cos(angle) * length, y: tip.y - Math.sin(angle) * length };
  context.beginPath();
  context.moveTo(end.x, end.y);
  context.lineTo(tip.x, tip.y);
  context.lineCap = "round";
  context.lineWidth = Math.max(1.05, pitch * 0.47);
  context.strokeStyle = "#fff2d8";
  context.globalAlpha = 0.96;
  context.stroke();
}

function needleAt(sweep: NeedleSweep, progress: number) {
  const offset = (sweep.points.length - 1) * Math.max(0, Math.min(1, progress));
  const left = Math.floor(offset);
  return lerpPoint(sweep.points[left], sweep.points[left + 1] ?? sweep.points[left], offset - left);
}

function stitchTile(thread: Thread) {
  const tile = document.createElement("canvas");
  tile.width = 48;
  tile.height = 48;
  const context = tile.getContext("2d")!;
  context.scale(4, 4);
  context.lineCap = "round";
  context.lineJoin = "round";
  const light: Thread = [255, 247, 232];
  const shade: Thread = [49, 28, 29];
  const stroke = (path: Path2D, width: number, color: Thread, alpha = 1) => {
    context.lineWidth = width;
    context.strokeStyle = `rgba(${color.join(",")},${alpha})`;
    context.stroke(path);
  };

  // Each leg of the loop has its own shadow, lit crest and twisted fibres.
  const left = new Path2D("M 2 2.25 C 2.05 5.25 3.75 7.85 6.04 9.6");
  const right = new Path2D("M 10.02 2.25 C 9.88 5.22 8.12 7.98 6.02 9.74");
  stroke(left, 4.1, shade, 0.46);
  stroke(right, 4.1, shade, 0.46);
  stroke(left, 3.88, mixThread(thread, shade, 0.28));
  stroke(left, 3.1, thread);
  stroke(new Path2D("M 1.66 2.02 C 1.72 4.88 3.37 7.2 5.65 9.2"), 0.72, mixThread(thread, light, 0.52));
  stroke(right, 3.88, mixThread(thread, shade, 0.3));
  stroke(right, 3.1, thread);
  stroke(new Path2D("M 9.63 2.14 C 9.47 4.9 7.74 7.63 5.65 9.42"), 0.72, mixThread(thread, light, 0.64));
  stroke(new Path2D("M 1.22 3.16 L 2.65 2.64 M 1.73 4.84 L 3.19 4.13 M 2.58 6.46 L 3.92 5.69 M 3.65 7.93 L 4.92 7 M 8.67 3.11 L 10.64 3.56 M 8.13 4.84 L 10.03 5.35 M 7.23 6.39 L 8.93 7.12 M 6.08 7.85 L 7.69 8.66"), 0.29, shade, 0.4);
  stroke(new Path2D("M 1.15 2.28 Q 0.6 1.84 0.45 1.12 M 2.19 5.36 Q 1.05 5.71 0.75 5.09 M 9.83 2.19 Q 11.4 1.89 11.42 1.43 M 8.72 6.56 Q 10.18 6.74 10.63 6.04 M 5.98 9.72 Q 6.6 10.59 5.73 11.5"), 0.19, mixThread(thread, light, 0.4), 0.66);
  return tile;
}

export default function Knit({ text, color, animate = true, className }: KnitProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeline = useRef<{ text: string; start: number }[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const graphemes = segmentCharacters(text);
    let prefix = 0;
    while (prefix < graphemes.length && timeline.current[prefix]?.text === graphemes[prefix]) prefix++;
    let frame = 0;
    let active = true;
    let width = 0;
    let paint: ((now: number) => void) | undefined;

    const resize = () => {
      if (canvas.clientWidth === width) return;
      width = canvas.clientWidth;
      rebuild();
    };
    const draw = () => {
      cancelAnimationFrame(frame);
      if (paint) frame = requestAnimationFrame(paint);
    };
    let rebuild = () => {};
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    motion.addEventListener("change", draw);

    void loadLetteringFace().then((loaded) => {
      if (!active) return;
      const now = performance.now();
      const previous = timeline.current.slice(0, prefix);
      let previousLetter = previous.findLast(({ text }) => text.trim());
      let letterCount = previous.filter(({ text }) => text.trim()).length;
      let wordBreak = prefix > 0 && !previous[prefix - 1].text.trim();
      const readyAt = now + (previousLetter ? bridgeDuration : entryDuration);
      timeline.current = graphemes.map((segment, index) => {
        if (!animate || motion.matches) return { text: segment, start: -Infinity };
        if (index < prefix) return previous[index];
        if (!segment.trim()) {
          wordBreak = true;
          return { text: segment, start: -Infinity };
        }

        let beat = letterBeats[letterCount % letterBeats.length];
        if (wordBreak) beat = wordBeat;
        if (previousLetter && /[.!?…,。！？、]/u.test(previousLetter.text)) beat = punctuationBeat;
        const start = Math.max(readyAt, (previousLetter?.start ?? -Infinity) + beat);
        previousLetter = { text: segment, start };
        letterCount++;
        wordBreak = false;
        return previousLetter;
      });

      const fonts = loaded ? `"${faceName}", ` : "";
      const font = `700 ${glyphSize * sampleScale}px ${fonts}"Noto Sans CJK KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
      const mask = document.createElement("canvas");
      const letters = graphemes.map((segment, index) => ({ ...glyphMask(segment, mask, font), text: segment, index }));
      const palette = threadPalette(color);
      const tiles = palette.map(stitchTile);

      rebuild = () => {
        if (!width) return;
        const preferred = parseFloat(getComputedStyle(canvas).getPropertyValue("--knit-stitch-size")) || 3.25;
        const pitch = Math.min(preferred, Math.max(1.55, width / 138));
        const lines = layoutLines(letters, width / pitch - 1);
        const height = Math.ceil((lines.length * lineHeight - 1) * pitch);
        const scale = Math.min(window.devicePixelRatio || 1, 3);
        canvas.width = Math.ceil(width * scale);
        canvas.height = Math.ceil(height * scale);
        canvas.style.height = `${height}px`;
        context.setTransform(scale, 0, 0, scale, 0, 0);
        const tileSize = pitch * 1.2;
        const bridges: TimedYarn[] = [];
        const sweeps: NeedleSweep[] = [];
        const stitches = lines.flatMap((line, row) => {
          let left = (width - (line.width - 1) * pitch) / 2;
          let previous: { letter: Letter; left: number } | undefined;
          return line.letters.flatMap((letter) => {
            const start = timeline.current[letter.index].start;
            const lineTop = row * lineHeight;
            const position = left;
            left += letter.width * pitch;
            if (!letter.stitches.length) return [];

            const tint = (x: number, y: number) => threadIndex(color, tiles.length, letter, row, x, y, letters.length);
            const bridge = previous && carriedThread(previous, letter, position, row, pitch);
            if (bridge) {
              bridges.push({
                from: bridge.from,
                to: bridge.to,
                thread: palette[tint(bridge.toX, bridge.toY)],
                start: start - bridgeDuration,
                duration: bridgeDuration,
                persistent: true,
              });
            }
            previous = { letter, left: position };

            const columns: number[][] = Array.from({ length: letter.width }, () => []);
            for (const { x, y } of letter.stitches) columns[x].push(y);
            const points = bridge ? [bridge.to] : [];
            columns.forEach((ys, x) => {
              if (!ys.length) return;
              const y = ys[Math.floor(ys.length / 2)];
              points.push({ x: position + (x + 0.5) * pitch, y: (lineTop + y + 0.58) * pitch });
            });
            const thread = palette[tint(Math.floor(letter.width / 2), 15)];
            const first = columns.findIndex((column) => column.length > 0);
            const last = columns.findLastIndex((column) => column.length > 0);
            const span = last - first + 1;
            // Strike groups of neighboring stitch columns together, like a typewriter stamp.
            const strikes = Math.min(3, Math.ceil(span / 7));
            sweeps.push({ points, thread, start, duration: strikeInterval * strikes });
            if (!bridge) {
              const to = points[0];
              const duration = sweeps.length === 1 ? entryDuration : bridgeDuration;
              bridges.push({
                from: { x: Math.max(pitch, to.x - pitch * 6), y: Math.max(pitch, to.y - pitch * 3) },
                to,
                thread,
                start: start - duration,
                duration,
                persistent: false,
              });
            }

            return letter.stitches.map(({ x, y }) => ({
              x: position + (x - 0.1) * pitch,
              y: (lineTop + y - 0.1) * pitch,
              tile: tiles[tint(x, y)],
              start: start + Math.floor((x - first) / span * strikes) * strikeInterval,
            }));
          });
        });

        paint = (time) => {
          let pending = false;
          context.clearRect(0, 0, width, height);
          let head: { tip: Point; direction: Point } | undefined;
          for (const bridge of bridges) {
            const progress = motion.matches ? 1 : Math.min(1, (time - bridge.start) / bridge.duration);
            if (progress <= 0 || (progress === 1 && !bridge.persistent)) continue;
            const movingHead = paintYarn(context, bridge, pitch, progress);
            if (progress < 1) head = movingHead;
          }
          context.globalAlpha = 1;
          for (const stitch of stitches) {
            const settle = motion.matches ? 1 : Math.min(1, (time - stitch.start) / strikeSettle);
            if (settle < 1) pending = true;
            if (settle < 0) continue;
            const overshoot = tileSize * 0.18 * (1 - settle) ** 2;
            const size = tileSize + overshoot;
            context.drawImage(stitch.tile, stitch.x - overshoot / 2, stitch.y - overshoot, size, size);
          }
          const sweep = !motion.matches && sweeps.find(({ start, duration }) => time >= start && time < start + duration);
          if (sweep) {
            const progress = (time - sweep.start) / sweep.duration;
            const tip = needleAt(sweep, progress);
            const tail = needleAt(sweep, progress - 0.23);
            head = paintYarn(context, { from: tail, to: tip, thread: sweep.thread }, pitch, 1);
          }
          if (head) paintNeedle(context, head.tip, head.direction, pitch);
          context.globalAlpha = 1;
          if (pending) frame = requestAnimationFrame(paint!);
        };
        draw();
      };
      width = canvas.clientWidth;
      rebuild();
    });

    return () => {
      active = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener("change", draw);
    };
  }, [text, color, animate, className]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      role="img"
      aria-label={text}
      style={{ display: "block", width: "100%", height: 76 }}
    >
      {text}
    </canvas>
  );
}
