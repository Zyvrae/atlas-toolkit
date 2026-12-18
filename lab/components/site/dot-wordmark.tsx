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
const LATIN_COLS = WORD.length * GRID_SIZE + (WORD.length - 1) * GAP_COLS; // 29
const LATIN_ROWS = GRID_SIZE + MACRON_ROWS; // 7

// Subdivide each Latin cell 2x2 (CELL = 10) so Kanji "抗体" strokes are crisp while total dots stay < 400.
const SUB = 2;
const CELL = 10;
const TOTAL_COLS = LATIN_COLS * SUB; // 58
const TOTAL_ROWS = LATIN_ROWS * SUB; // 14

const PAD = 32;
const INNER_W = TOTAL_COLS * CELL; // 580
const INNER_H = TOTAL_ROWS * CELL; // 140
const VIEW_W = INNER_W + PAD * 2; // 644
const VIEW_H = INNER_H + PAD * 2; // 204

const BASE_R = CELL * 0.52;
const MELT_R = BASE_R * 1.3;
const GOO_STD_DEV = Number((BASE_R * 0.28).toFixed(2));
const MAX_DOTS = 390;

type Phase = "rest" | "melt" | "scramble" | "settle";

interface Point {
  x: number;
  y: number;
  clusterIdx: number;
}

interface DotTarget {
  cx: number;
  cy: number;
  r: number;
}

const MELT_TRANSITION: Transition = {
  duration: 0.3,
  ease: [0.65, 0, 0.35, 1],
};

const SCRAMBLE_TRANSITION: Transition = {
  duration: 0.14,
  ease: [0.22, 1, 0.36, 1],
};

const SETTLE_TRANSITION: Transition = {
  type: "spring",
  stiffness: 300,
  damping: 20,
  mass: 0.8,
};

function buildLatinDots(): Point[] {
  const pts: Point[] = [];

  const pushSubBlock = (coarseCol: number, coarseRow: number, clusterIdx: number) => {
    for (let dy = 0; dy < SUB; dy++) {
      for (let dx = 0; dx < SUB; dx++) {
        const col = coarseCol * SUB + dx;
        const row = coarseRow * SUB + dy;
        pts.push({
          x: PAD + col * CELL + CELL / 2,
          y: PAD + row * CELL + CELL / 2,
          clusterIdx,
        });
      }
    }
  };

  WORD.forEach((letter, letterIdx) => {
    const grid = LETTERS[letter];
    const colOffset = letterIdx * (GRID_SIZE + GAP_COLS);

    if (letter === "O") {
      for (let colIdx = 1; colIdx <= 3; colIdx++) {
        pushSubBlock(colOffset + colIdx, 0, letterIdx);
      }
    }

    grid.forEach((rowStr, rowIdx) => {
      for (let colIdx = 0; colIdx < rowStr.length; colIdx++) {
        if (rowStr[colIdx] === "1") {
          pushSubBlock(colOffset + colIdx, rowIdx + MACRON_ROWS, letterIdx);
        }
      }
    });
  });

  return pts;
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
  ctx.font = `900 132px ${fontFamily}, "Noto Sans JP", sans-serif`;

  // Draw the two characters spaced cleanly in the center of the wordmark canvas
  ctx.fillText("抗", INNER_W / 2 - 86, INNER_H / 2 + 4);
  ctx.fillText("体", INNER_W / 2 + 86, INNER_H / 2 + 4);

  const img = ctx.getImageData(0, 0, INNER_W, INNER_H).data;
  const pts: Point[] = [];

  for (let row = 0; row < TOTAL_ROWS; row++) {
    for (let col = 0; col < TOTAL_COLS; col++) {
      const px = Math.floor(col * CELL + CELL / 2);
      const py = Math.floor(row * CELL + CELL / 2);
      const alpha = img[(py * INNER_W + px) * 4 + 3];
      if (alpha > 80) {
        pts.push({
          x: PAD + px,
          y: PAD + py,
          clusterIdx: px < INNER_W / 2 ? 1 : 3,
        });
      }
    }
  }

  return pts.slice(0, MAX_DOTS);
}

function buildPoolTargets(points: Point[], poolSize: number): DotTarget[] {
  if (points.length === 0) return [];
  const out: DotTarget[] = new Array(poolSize);
  for (let i = 0; i < poolSize; i++) {
    if (i < points.length) {
      out[i] = { cx: points[i].x, cy: points[i].y, r: BASE_R };
    } else {
      const anchor = points[i % points.length];
      out[i] = { cx: anchor.x, cy: anchor.y, r: 0 };
    }
  }
  return out;
}

export function DotWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const latinDots = useMemo(() => buildLatinDots(), []);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const inView = useInView(svgRef, { once: true, amount: 0.3 });

  const [kanjiDots, setKanjiDots] = useState<Point[] | null>(null);
  const [phase, setPhase] = useState<Phase>("rest");
  const [targets, setTargets] = useState<DotTarget[]>(() =>
    buildPoolTargets(latinDots, latinDots.length)
  );

  const isRunningRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const poolSize = useMemo(
    () => Math.max(latinDots.length, kanjiDots?.length ?? 0),
    [latinDots.length, kanjiDots]
  );

  const latinPool = useMemo(
    () => buildPoolTargets(latinDots, poolSize),
    [latinDots, poolSize]
  );

  const kanjiPool = useMemo(
    () =>
      kanjiDots && kanjiDots.length > 0
        ? buildPoolTargets(kanjiDots, poolSize)
        : latinPool,
    [kanjiDots, latinPool, poolSize]
  );

  // Sample 抗体 once document.fonts is ready and cache in state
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

  // Keep rest targets synced when poolSize updates on mount
  useEffect(() => {
    if (!isRunningRef.current) {
      setTargets(latinPool);
    }
  }, [latinPool]);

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

  const triggerMelt = useCallback(
    (sourcePool: DotTarget[]) => {
      setPhase("melt");
      const clusterCenters = WORD.map((_, i) => ({
        x: PAD + ((i * (GRID_SIZE + GAP_COLS) + GRID_SIZE / 2) * SUB) * CELL,
        y: PAD + INNER_H / 2,
      }));
      setTargets(
        sourcePool.map((t, idx) => {
          if (t.r === 0) return t;
          const cluster =
            clusterCenters[
              Math.min(
                clusterCenters.length - 1,
                Math.floor(((t.cx - PAD) / INNER_W) * clusterCenters.length)
              )
            ];
          return {
            cx: cluster.x + (Math.random() * 2 - 1) * CELL * 1.4,
            cy: cluster.y + (Math.random() * 2 - 1) * CELL * 1.4,
            r: idx % 2 === 0 ? MELT_R : BASE_R,
          };
        })
      );
    },
    []
  );

  const triggerScramble = useCallback((activeCount: number, totalPool: number) => {
    setPhase("scramble");
    const next: DotTarget[] = new Array(totalPool);
    for (let i = 0; i < totalPool; i++) {
      if (i >= activeCount) {
        const anchor = next[i % activeCount];
        next[i] = { cx: anchor.cx, cy: anchor.cy, r: 0 };
      } else {
        const col = Math.floor(Math.random() * TOTAL_COLS);
        const row = Math.floor(Math.random() * TOTAL_ROWS);
        next[i] = {
          cx: PAD + col * CELL + CELL / 2,
          cy: PAD + row * CELL + CELL / 2,
          r: BASE_R,
        };
      }
    }
    setTargets(next);
  }, []);

  const runSequence = useCallback(() => {
    if (prefersReducedMotion || isRunningRef.current || !kanjiDots) return;
    isRunningRef.current = true;
    clearAllTimers();

    const activeCount = Math.max(latinDots.length, kanjiDots.length);

    // 0-300ms: melt from KŌTAI
    triggerMelt(latinPool);

    // 300-1500ms: scramble
    for (let t = 300; t < 1500; t += 180) {
      schedule(() => triggerScramble(activeCount, poolSize), t);
    }

    // 1500-2000ms: settle into 抗体
    schedule(() => {
      setPhase("settle");
      setTargets(kanjiPool);
    }, 1500);

    // Hold 抗体 for 1500ms (2000-3500ms), then melt (3500-3800ms)
    schedule(() => {
      triggerMelt(kanjiPool);
    }, 3500);

    // 3800-4600ms: scramble 800ms
    for (let t = 3800; t < 4600; t += 180) {
      schedule(() => triggerScramble(activeCount, poolSize), t);
    }

    // 4600-5100ms: settle back into KŌTAI
    schedule(() => {
      setPhase("settle");
      setTargets(latinPool);
    }, 4600);

    schedule(() => {
      setPhase("rest");
      isRunningRef.current = false;
    }, 5150);
  }, [
    clearAllTimers,
    kanjiDots,
    kanjiPool,
    latinDots.length,
    latinPool,
    poolSize,
    prefersReducedMotion,
    schedule,
    triggerMelt,
    triggerScramble,
  ]);

  // Auto-play once on first scroll into view once kanji targets are ready
  const hasAutoPlayedRef = useRef(false);
  useEffect(() => {
    if (inView && kanjiDots && !hasAutoPlayedRef.current && !prefersReducedMotion) {
      hasAutoPlayedRef.current = true;
      runSequence();
    }
  }, [inView, kanjiDots, prefersReducedMotion, runSequence]);

  const transition =
    phase === "melt"
      ? MELT_TRANSITION
      : phase === "scramble"
        ? SCRAMBLE_TRANSITION
        : SETTLE_TRANSITION;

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
      </defs>

      <g filter="url(#goo)" aria-hidden="true">
        {prefersReducedMotion
          ? latinDots.map((dot, idx) => (
              <circle
                key={`static-${idx}`}
                cx={dot.x}
                cy={dot.y}
                r={BASE_R}
                fill="var(--ink)"
              />
            ))
          : targets.map((target, idx) => (
              <motion.circle
                key={`pool-${idx}`}
                cx={latinPool[idx]?.cx ?? target.cx}
                cy={latinPool[idx]?.cy ?? target.cy}
                r={latinPool[idx]?.r ?? target.r}
                fill="var(--ink)"
                animate={{ cx: target.cx, cy: target.cy, r: target.r }}
                transition={transition}
              />
            ))}
      </g>
    </svg>
  );
}
