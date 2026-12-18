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
const TOTAL_COLS = WORD.length * GRID_SIZE + (WORD.length - 1) * GAP_COLS;
const TOTAL_ROWS = GRID_SIZE + MACRON_ROWS;

const CELL = 20;
const PAD = 32;
const BASE_R = CELL * 0.52;
const MELT_R = BASE_R * 1.3;
const VIEW_W = TOTAL_COLS * CELL + PAD * 2;
const VIEW_H = TOTAL_ROWS * CELL + PAD * 2;
const GOO_STD_DEV = Number((BASE_R * 0.28).toFixed(2));

type Phase = "rest" | "melt" | "scramble" | "settle";

interface Dot {
  id: string;
  letterIdx: number;
  homeX: number;
  homeY: number;
  centerX: number;
  centerY: number;
  colOffset: number;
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

function buildDots(): { dots: Dot[]; letterDotIndices: number[][] } {
  const dots: Dot[] = [];
  const letterDotIndices: number[][] = WORD.map(() => []);

  WORD.forEach((letter, letterIdx) => {
    const grid = LETTERS[letter];
    const colOffset = letterIdx * (GRID_SIZE + GAP_COLS);
    const centerX = PAD + (colOffset + GRID_SIZE / 2) * CELL;
    const centerY = PAD + (MACRON_ROWS + GRID_SIZE / 2) * CELL;

    if (letter === "O") {
      for (let colIdx = 1; colIdx <= 3; colIdx++) {
        const col = colOffset + colIdx;
        const dotIndex = dots.length;
        letterDotIndices[letterIdx].push(dotIndex);
        dots.push({
          id: `macron-${letterIdx}-${colIdx}`,
          letterIdx,
          homeX: PAD + col * CELL + CELL / 2,
          homeY: PAD + CELL / 2,
          centerX,
          centerY,
          colOffset,
        });
      }
    }

    grid.forEach((rowStr, rowIdx) => {
      for (let colIdx = 0; colIdx < rowStr.length; colIdx++) {
        if (rowStr[colIdx] === "1") {
          const col = colOffset + colIdx;
          const dotIndex = dots.length;
          letterDotIndices[letterIdx].push(dotIndex);
          dots.push({
            id: `${letter}-${letterIdx}-${rowIdx}-${colIdx}`,
            letterIdx,
            homeX: PAD + col * CELL + CELL / 2,
            homeY: PAD + (rowIdx + MACRON_ROWS) * CELL + CELL / 2,
            centerX,
            centerY,
            colOffset,
          });
        }
      }
    });
  });

  return { dots, letterDotIndices };
}

function sampleCells(count: number): number[] {
  const cells = Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, i) => i);
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  return cells.slice(0, count);
}

export function DotWordmark() {
  const prefersReducedMotion = useReducedMotion();
  const { dots, letterDotIndices } = useMemo(() => buildDots(), []);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const inView = useInView(svgRef, { once: true, amount: 0.3 });

  const isRunningRef = useRef(false);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const [letterPhases, setLetterPhases] = useState<Phase[]>(() =>
    WORD.map(() => "rest")
  );
  const [targets, setTargets] = useState<DotTarget[]>(() =>
    dots.map((d) => ({ cx: d.homeX, cy: d.homeY, r: BASE_R }))
  );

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
    if (prefersReducedMotion || isRunningRef.current) return;
    isRunningRef.current = true;
    clearAllTimers();

    const maxLetterDelay = (WORD.length - 1) * 60;

    WORD.forEach((_, letterIdx) => {
      const startDelay = letterIdx * 60;
      const indices = letterDotIndices[letterIdx];

      // a) MELT: 0 to 300ms (staggered 60ms per letter)
      schedule(() => {
        setLetterPhases((prev) => {
          const next = [...prev];
          next[letterIdx] = "melt";
          return next;
        });
        setTargets((prev) => {
          const next = [...prev];
          indices.forEach((dotIdx) => {
            const d = dots[dotIdx];
            next[dotIdx] = {
              cx: d.centerX + (Math.random() * 2 - 1) * CELL * 0.75,
              cy: d.centerY + (Math.random() * 2 - 1) * CELL * 0.75,
              r: MELT_R,
            };
          });
          return next;
        });
      }, startDelay);

      // b) SCRAMBLE: 300 to 1800ms, jumping every 150-250ms per letter
      const scrambleStart = startDelay + 300;
      const scrambleEnd = startDelay + 1800;

      const triggerScrambleStep = (currentTime: number) => {
        if (currentTime >= scrambleEnd) return;
        schedule(() => {
          setLetterPhases((prev) => {
            const next = [...prev];
            next[letterIdx] = "scramble";
            return next;
          });
          const picked = sampleCells(indices.length);
          setTargets((prev) => {
            const next = [...prev];
            indices.forEach((dotIdx, i) => {
              const cellIdx = picked[i];
              const row = Math.floor(cellIdx / GRID_SIZE);
              const col = cellIdx % GRID_SIZE;
              const d = dots[dotIdx];
              next[dotIdx] = {
                cx: PAD + (d.colOffset + col) * CELL + CELL / 2,
                cy: PAD + (row + MACRON_ROWS) * CELL + CELL / 2,
                r: BASE_R,
              };
            });
            return next;
          });
        }, currentTime);

        const stepInterval = 150 + Math.floor(Math.random() * 101);
        triggerScrambleStep(currentTime + stepInterval);
      };

      triggerScrambleStep(scrambleStart);

      // c) SETTLE: 1800 to 2300ms
      schedule(() => {
        setLetterPhases((prev) => {
          const next = [...prev];
          next[letterIdx] = "settle";
          return next;
        });
        setTargets((prev) => {
          const next = [...prev];
          indices.forEach((dotIdx) => {
            const d = dots[dotIdx];
            next[dotIdx] = {
              cx: d.homeX,
              cy: d.homeY,
              r: BASE_R,
            };
          });
          return next;
        });
      }, scrambleEnd);
    });

    schedule(() => {
      setLetterPhases(WORD.map(() => "rest"));
      isRunningRef.current = false;
    }, maxLetterDelay + 2300);
  }, [clearAllTimers, dots, letterDotIndices, prefersReducedMotion, schedule]);

  // Replay once automatically when footer first scrolls into view
  useEffect(() => {
    if (inView && !prefersReducedMotion) {
      runSequence();
    }
  }, [inView, prefersReducedMotion, runSequence]);

  return (
    <svg
      ref={svgRef}
      role="img"
      aria-label="Kōtai"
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
        {dots.map((dot, idx) => {
          if (prefersReducedMotion) {
            return (
              <circle
                key={dot.id}
                cx={dot.homeX}
                cy={dot.homeY}
                r={BASE_R}
                fill="var(--ink)"
              />
            );
          }

          const phase = letterPhases[dot.letterIdx];
          const target = targets[idx];
          const transition =
            phase === "melt"
              ? MELT_TRANSITION
              : phase === "scramble"
                ? SCRAMBLE_TRANSITION
                : SETTLE_TRANSITION;

          return (
            <motion.circle
              key={dot.id}
              cx={dot.homeX}
              cy={dot.homeY}
              r={BASE_R}
              fill="var(--ink)"
              animate={{ cx: target.cx, cy: target.cy, r: target.r }}
              transition={transition}
            />
          );
        })}
      </g>
    </svg>
  );
}
