"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useInView, useReducedMotion, type Transition } from "motion/react";

const LETTERS: Record<string, string[]> = {
  K: [
    "10010",
    "10100",
    "11000",
    "10100",
    "10010",
  ],
  O: [
    "01110",
    "10001",
    "10001",
    "10001",
    "01110",
  ],
  T: [
    "11111",
    "00100",
    "00100",
    "00100",
    "00100",
  ],
  A: [
    "01110",
    "10001",
    "11111",
    "10001",
    "10001",
  ],
  I: [
    "11111",
    "00100",
    "00100",
    "00100",
    "11111",
  ],
};

const WORD = ["K", "O", "T", "A", "I"] as const;
const GRID_SIZE = 5;
const MACRON_ROWS = 2; // row 0 = macron, row 1 = 1-row gap, rows 2..6 = 5x5 letters
const GAP_COLS = 1;
const TOTAL_COLS = WORD.length * GRID_SIZE + (WORD.length - 1) * GAP_COLS; // 29
const TOTAL_ROWS = GRID_SIZE + MACRON_ROWS; // 7

const CELL = 20;
const PAD = 32;
const INNER_W = TOTAL_COLS * CELL; // 580
const INNER_H = TOTAL_ROWS * CELL; // 140
const VIEW_W = INNER_W + PAD * 2; // 644
const VIEW_H = INNER_H + PAD * 2; // 204

const BASE_R = CELL * 0.52; // 10.4
const GATHER_R = BASE_R * 1.15;
const GOO_STD_DEV = Number((BASE_R * 0.28).toFixed(2)); // 2.91

const KANJI_CELL = CELL * 0.55; // 11
const KANJI_R = KANJI_CELL * 0.46; // 5.06 (reduced from 0.52 so strokes stay distinct)
const KANJI_GATHER_R = KANJI_R * 1.15;
const KANJI_GOO_STD_DEV = Number((KANJI_R * 0.28).toFixed(2)); // 1.60
const MAX_DOTS = 319;

type Phase =
  | "rest-latin"
  | "gather-to-kanji"
  | "flow-to-kanji"
  | "settle-kanji"
  | "hold-kanji"
  | "gather-to-latin"
  | "flow-to-latin"
  | "settle-latin";

interface Point {
  x: number;
  y: number;
  centerX: number;
  centerY: number;
}

interface Pair {
  from: Point;
  to: Point;
  hasFrom: boolean;
  hasTo: boolean;
}

const GATHER_TRANSITION: Transition = {
  duration: 0.15,
  ease: [0.65, 0, 0.35, 1],
};

const SETTLE_TRANSITION: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 26,
};

function buildLatinDots(): Point[] {
  const pts: Point[] = [];

  WORD.forEach((letter, letterIdx) => {
    const grid = LETTERS[letter];
    const colOffset = letterIdx * (GRID_SIZE + GAP_COLS);
    const centerX = PAD + (colOffset + GRID_SIZE / 2) * CELL;
    const centerY = PAD + (MACRON_ROWS + GRID_SIZE / 2) * CELL;

    if (letter === "O") {
      for (let colIdx = 1; colIdx <= 3; colIdx++) {
        const col = colOffset + colIdx;
        pts.push({
          x: PAD + col * CELL + CELL / 2,
          y: PAD + CELL / 2,
          centerX,
          centerY,
        });
      }
    }

    grid.forEach((rowStr, rowIdx) => {
      for (let colIdx = 0; colIdx < rowStr.length; colIdx++) {
        if (rowStr[colIdx] === "1") {
          const col = colOffset + colIdx;
          pts.push({
            x: PAD + col * CELL + CELL / 2,
            y: PAD + (rowIdx + MACRON_ROWS) * CELL + CELL / 2,
            centerX,
            centerY,
          });
        }
      }
    });
  });

  return pts.sort((a, b) => a.x - b.x || a.y - b.y);
}

function sampleKanjiDots(fontFamily: string): Point[] {
  const canvas = document.createElement("canvas");
  canvas.width = INNER_W;
  canvas.height = INNER_H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];

  ctx.clearRect(0, 0, INNER_W, INNER_H);
  ctx.fillStyle = "#000000";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `900 136px ${fontFamily}, "Noto Sans JP", sans-serif`;

  const leftCenter = INNER_W / 2 - 96;
  const rightCenter = INNER_W / 2 + 96;
  const textY = INNER_H / 2 + 4;

  ctx.fillText("抗", leftCenter, textY);
  ctx.fillText("体", rightCenter, textY);

  const img = ctx.getImageData(0, 0, INNER_W, INNER_H).data;
  const cols = Math.floor(INNER_W / KANJI_CELL);
  const rows = Math.floor(INNER_H / KANJI_CELL);
  const offsetX = (INNER_W - cols * KANJI_CELL) / 2;
  const offsetY = (INNER_H - rows * KANJI_CELL) / 2;
  const pts: Point[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = offsetX + col * KANJI_CELL + KANJI_CELL / 2;
      const cy = offsetY + row * KANJI_CELL + KANJI_CELL / 2;

      // 3x3 point grid inside the cell; "on" if >= 50% (5/9) are filled
      let filledCount = 0;
      for (const oy of [-0.28, 0, 0.28]) {
        for (const ox of [-0.28, 0, 0.28]) {
          const sx = Math.min(
            INNER_W - 1,
            Math.max(0, Math.round(cx + ox * KANJI_CELL))
          );
          const sy = Math.min(
            INNER_H - 1,
            Math.max(0, Math.round(cy + oy * KANJI_CELL))
          );
          if (img[(sy * INNER_W + sx) * 4 + 3] > 80) {
            filledCount++;
          }
        }
      }

      if (filledCount >= 5) {
        const isLeft = cx < INNER_W / 2;
        pts.push({
          x: PAD + cx,
          y: PAD + cy,
          centerX: PAD + (isLeft ? leftCenter : rightCenter),
          centerY: PAD + INNER_H / 2,
        });
      }
    }
  }

  return pts.slice(0, MAX_DOTS).sort((a, b) => a.x - b.x || a.y - b.y);
}

function nearestPoint(target: Point, candidates: Point[]): Point {
  let best = candidates[0];
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = (c.x - target.x) ** 2 + (c.y - target.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function buildPairs(latin: Point[], kanji: Point[]): Pair[] {
  const minLen = Math.min(latin.length, kanji.length);
  const pairs: Pair[] = [];

  for (let i = 0; i < minLen; i++) {
    pairs.push({
      from: latin[i],
      to: kanji[i],
      hasFrom: true,
      hasTo: true,
    });
  }

  if (latin.length > minLen) {
    for (let i = minLen; i < latin.length; i++) {
      pairs.push({
        from: latin[i],
        to: nearestPoint(latin[i], kanji),
        hasFrom: true,
        hasTo: false,
      });
    }
  } else if (kanji.length > minLen) {
    for (let i = minLen; i < kanji.length; i++) {
      pairs.push({
        from: nearestPoint(kanji[i], latin),
        to: kanji[i],
        hasFrom: false,
        hasTo: true,
      });
    }
  }

  return pairs;
}

function arcMidpoint(ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return { x: (ax + bx) / 2, y: (ay + by) / 2 };
  const nx = -dy / dist;
  const ny = dx / dist;
  const offset = dist * 0.15;
  return {
    x: (ax + bx) / 2 + nx * offset,
    y: (ay + by) / 2 + ny * offset,
  };
}

export function DotWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const latinDots = useMemo(() => buildLatinDots(), []);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const inView = useInView(svgRef, { once: true, amount: 0.3 });

  const [kanjiDots, setKanjiDots] = useState<Point[] | null>(null);
  const [phase, setPhase] = useState<Phase>("rest-latin");

  const isRunningRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const pairs = useMemo(() => {
    if (!kanjiDots || kanjiDots.length === 0) return [];
    return buildPairs(latinDots, kanjiDots);
  }, [latinDots, kanjiDots]);

  useEffect(() => {
    let cancelled = false;

    async function loadKanji() {
      if (typeof document === "undefined") return;
      await document.fonts.ready;
      if (cancelled) return;

      const computed = getComputedStyle(document.documentElement)
        .getPropertyValue("--font-noto-sans-jp")
        .trim();
      const fontFamily = computed || '"Noto Sans JP"';
      const sampled = sampleKanjiDots(fontFamily);
      if (!cancelled && sampled.length > 0) {
        setKanjiDots(sampled);
      }
    }

    loadKanji();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearAllTimers = useCallback(() => {
    timersRef.current.forEach((t) => clearTimeout(t));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearAllTimers();
  }, [clearAllTimers]);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const t = setTimeout(fn, ms);
    timersRef.current.push(t);
    return t;
  }, []);

  const runSequence = useCallback(() => {
    if (prefersReducedMotion || isRunningRef.current || pairs.length === 0) {
      return;
    }
    isRunningRef.current = true;
    clearAllTimers();

    // KŌTAI -> 抗体 (850ms)
    setPhase("gather-to-kanji");
    schedule(() => setPhase("flow-to-kanji"), 150);
    schedule(() => setPhase("settle-kanji"), 650);
    schedule(() => setPhase("hold-kanji"), 850);

    // Hold 抗体 for 3.5s (850 -> 4350ms), then return to KŌTAI (850ms)
    schedule(() => setPhase("gather-to-latin"), 4350);
    schedule(() => setPhase("flow-to-latin"), 4500);
    schedule(() => setPhase("settle-latin"), 5000);
    schedule(() => {
      setPhase("rest-latin");
      isRunningRef.current = false;
    }, 5200);
  }, [clearAllTimers, pairs.length, prefersReducedMotion, schedule]);

  // Auto-play once on first scroll into view
  const hasAutoPlayedRef = useRef(false);
  useEffect(() => {
    if (
      inView &&
      pairs.length > 0 &&
      !hasAutoPlayedRef.current &&
      !prefersReducedMotion
    ) {
      hasAutoPlayedRef.current = true;
      runSequence();
    }
  }, [inView, pairs.length, prefersReducedMotion, runSequence]);

  const useKanjiFilter =
    phase === "settle-kanji" ||
    phase === "hold-kanji" ||
    phase === "gather-to-latin";

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="Kōtai, 抗体, antibody"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      onPointerEnter={runSequence}
      className="mx-auto block h-auto w-[88%] cursor-pointer select-none max-md:w-full"
    >
      <defs>
        <filter id="goo" colorInterpolationFilters="sRGB">
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation={GOO_STD_DEV}
            result="blur"
          />
          <feColorMatrix
            in="blur"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
        <filter id="goo-kanji" colorInterpolationFilters="sRGB">
          <feGaussianBlur
            in="SourceGraphic"
            stdDeviation={KANJI_GOO_STD_DEV}
            result="blur"
          />
          <feColorMatrix
            in="blur"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>

      <g
        filter={useKanjiFilter ? "url(#goo-kanji)" : "url(#goo)"}
        aria-hidden="true"
      >
        {prefersReducedMotion || phase === "rest-latin" || pairs.length === 0
          ? latinDots.map((dot, idx) => (
              <circle
                key={`latin-${idx}`}
                cx={dot.x}
                cy={dot.y}
                r={BASE_R}
                fill="var(--ink)"
              />
            ))
          : phase === "hold-kanji" && kanjiDots
            ? kanjiDots.map((dot, idx) => (
                <circle
                  key={`kanji-${idx}`}
                  cx={dot.x}
                  cy={dot.y}
                  r={KANJI_R}
                  fill="var(--ink)"
                />
              ))
            : pairs.map((pair, idx) => {
                const normX = Math.min(
                  1,
                  Math.max(0, (pair.from.x - PAD) / INNER_W)
                );

                if (phase === "gather-to-kanji") {
                  if (!pair.hasFrom) return null;
                  const gx =
                    pair.from.x + (pair.from.centerX - pair.from.x) * 0.15;
                  const gy =
                    pair.from.y + (pair.from.centerY - pair.from.y) * 0.15;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.from.x}
                      cy={pair.from.y}
                      r={BASE_R}
                      fill="var(--ink)"
                      animate={{ cx: gx, cy: gy, r: GATHER_R }}
                      transition={GATHER_TRANSITION}
                    />
                  );
                }

                if (phase === "flow-to-kanji") {
                  const startX =
                    pair.from.x + (pair.from.centerX - pair.from.x) * 0.15;
                  const startY =
                    pair.from.y + (pair.from.centerY - pair.from.y) * 0.15;
                  const mid = arcMidpoint(startX, startY, pair.to.x, pair.to.y);
                  const startR = pair.hasFrom ? GATHER_R : 0.2;
                  const endR = pair.hasTo ? KANJI_R : 0.2;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={startX}
                      cy={startY}
                      r={startR}
                      fill="var(--ink)"
                      animate={{
                        cx: [startX, mid.x, pair.to.x],
                        cy: [startY, mid.y, pair.to.y],
                        r: endR,
                      }}
                      transition={{
                        duration: 0.25,
                        delay: normX * 0.25,
                        times: [0, 0.5, 1],
                        ease: [0.7, 0, 0.2, 1],
                      }}
                    />
                  );
                }

                if (phase === "settle-kanji") {
                  if (!pair.hasTo) return null;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.to.x}
                      cy={pair.to.y}
                      r={KANJI_R}
                      fill="var(--ink)"
                      animate={{ cx: pair.to.x, cy: pair.to.y, r: KANJI_R }}
                      transition={SETTLE_TRANSITION}
                    />
                  );
                }

                if (phase === "gather-to-latin") {
                  if (!pair.hasTo) return null;
                  const gx =
                    pair.to.x + (pair.to.centerX - pair.to.x) * 0.15;
                  const gy =
                    pair.to.y + (pair.to.centerY - pair.to.y) * 0.15;
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={pair.to.x}
                      cy={pair.to.y}
                      r={KANJI_R}
                      fill="var(--ink)"
                      animate={{ cx: gx, cy: gy, r: KANJI_GATHER_R }}
                      transition={GATHER_TRANSITION}
                    />
                  );
                }

                if (phase === "flow-to-latin") {
                  const startX =
                    pair.to.x + (pair.to.centerX - pair.to.x) * 0.15;
                  const startY =
                    pair.to.y + (pair.to.centerY - pair.to.y) * 0.15;
                  const mid = arcMidpoint(
                    startX,
                    startY,
                    pair.from.x,
                    pair.from.y
                  );
                  const startR = pair.hasTo ? KANJI_GATHER_R : 0.2;
                  const endR = pair.hasFrom ? BASE_R : 0.2;
                  const normBackX = Math.min(
                    1,
                    Math.max(0, 1 - (pair.to.x - PAD) / INNER_W)
                  );
                  return (
                    <motion.circle
                      key={`pair-${idx}`}
                      cx={startX}
                      cy={startY}
                      r={startR}
                      fill="var(--ink)"
                      animate={{
                        cx: [startX, mid.x, pair.from.x],
                        cy: [startY, mid.y, pair.from.y],
                        r: endR,
                      }}
                      transition={{
                        duration: 0.25,
                        delay: normBackX * 0.25,
                        times: [0, 0.5, 1],
                        ease: [0.7, 0, 0.2, 1],
                      }}
                    />
                  );
                }

                // settle-latin
                if (!pair.hasFrom) return null;
                return (
                  <motion.circle
                    key={`pair-${idx}`}
                    cx={pair.from.x}
                    cy={pair.from.y}
                    r={BASE_R}
                    fill="var(--ink)"
                    animate={{ cx: pair.from.x, cy: pair.from.y, r: BASE_R }}
                    transition={SETTLE_TRANSITION}
                  />
                );
              })}
      </g>
    </svg>
  );
}
