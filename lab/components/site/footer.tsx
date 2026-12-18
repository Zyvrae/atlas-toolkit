"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";

const WORDMARK = ["K", "ō", "t", "a", "i"];

const PRODUCT_LINKS = [
  { label: "Demo", href: "/demo" },
  { label: "How it works", href: "/how-it-works" },
  { label: "Network", href: "/network" },
];

const PROJECT_LINKS = [
  { label: "Credits", href: "/credits", external: false },
  {
    label: "GitHub",
    href: "https://github.com/Zyvrae/atlas-toolkit",
    external: true,
  },
];

const TEAM_MEMBERS = ["Trishanth", "Harshita"];

const EASE_OUT = [0.16, 1, 0.3, 1] as const;

export function Footer() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <footer
      className="relative overflow-hidden border-t px-12 pt-20 pb-12 max-md:px-6 max-md:pt-14 max-md:pb-10"
      style={{
        backgroundColor: "var(--void)",
        color: "var(--starlight)",
        borderColor: "color-mix(in srgb, var(--lavender) 14%, transparent)",
        backgroundImage:
          "radial-gradient(65% 75% at 50% 15%, color-mix(in srgb, var(--violet) 30%, transparent) 0%, color-mix(in srgb, var(--pink) 10%, transparent) 45%, transparent 75%)",
      }}
    >
      {/* Subtle top edge sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px"
        style={{
          background:
            "linear-gradient(90deg, transparent 0%, color-mix(in srgb, var(--aurora) 55%, transparent) 35%, color-mix(in srgb, var(--pink) 55%, transparent) 65%, transparent 100%)",
        }}
      />

      <div className="mx-auto flex w-full max-w-6xl flex-col gap-20 max-md:gap-12">
        {/* Closing line + monumental wordmark */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 24 }}
          whileInView={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
          className="flex flex-col items-center text-center"
        >
          <p
            className="mb-4 text-sm font-medium tracking-widest uppercase"
            style={{ color: "var(--peach)" }}
          >
            Every app, protected.
          </p>

          <div
            aria-label="Kōtai"
            className="flex select-none items-baseline justify-center font-semibold tracking-tight leading-none"
            style={{
              fontSize: "clamp(4.5rem, 15vw, 11.5rem)",
              color: "var(--starlight)",
            }}
          >
            {WORDMARK.map((char, index) => (
              <motion.span
                key={`${char}-${index}`}
                aria-hidden="true"
                whileHover={
                  prefersReducedMotion
                    ? undefined
                    : {
                        y: -10,
                        color: "var(--aurora)",
                        transition: { duration: 0.2, ease: EASE_OUT },
                      }
                }
                className="inline-block cursor-default"
              >
                {char}
              </motion.span>
            ))}
          </div>
        </motion.div>

        {/* Bottom split row: brand/small print left, link columns right */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
          whileInView={prefersReducedMotion ? undefined : { opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.55, delay: 0.08, ease: EASE_OUT }}
          className="flex items-end justify-between gap-12 border-t pt-10 max-md:flex-col max-md:items-start max-md:gap-10"
          style={{
            borderColor: "color-mix(in srgb, var(--lavender) 14%, transparent)",
          }}
        >
          <div className="flex max-w-md flex-col gap-2">
            <span
              className="text-sm font-semibold tracking-wide"
              style={{ color: "var(--starlight)" }}
            >
              Kōtai
            </span>
            <p className="text-xs" style={{ color: "var(--lavender)" }}>
              Built for ATLAS Hackathon 2026
            </p>
            <p
              className="text-xs leading-relaxed"
              style={{
                color: "color-mix(in srgb, var(--lavender) 75%, transparent)",
              }}
            >
              This product uses data from the NVD API but is not endorsed or
              certified by the NVD.
            </p>
          </div>

          <nav
            aria-label="Footer navigation"
            className="grid grid-cols-3 gap-12 max-sm:grid-cols-2 max-sm:gap-8"
          >
            <div className="flex flex-col gap-3">
              <h2
                className="text-xs font-semibold tracking-wider uppercase"
                style={{ color: "var(--lavender)" }}
              >
                Product
              </h2>
              <ul className="flex flex-col gap-2">
                {PRODUCT_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="inline-block py-1 text-sm transition-colors duration-150 hover:text-[var(--starlight)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aurora)]"
                      style={{ color: "var(--lavender)" }}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-3">
              <h2
                className="text-xs font-semibold tracking-wider uppercase"
                style={{ color: "var(--lavender)" }}
              >
                Project
              </h2>
              <ul className="flex flex-col gap-2">
                {PROJECT_LINKS.map((item) => (
                  <li key={item.href}>
                    {item.external ? (
                      <a
                        href={item.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-block py-1 text-sm transition-colors duration-150 hover:text-[var(--starlight)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aurora)]"
                        style={{ color: "var(--lavender)" }}
                      >
                        {item.label}
                      </a>
                    ) : (
                      <Link
                        href={item.href}
                        className="inline-block py-1 text-sm transition-colors duration-150 hover:text-[var(--starlight)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--aurora)]"
                        style={{ color: "var(--lavender)" }}
                      >
                        {item.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex flex-col gap-3">
              <h2
                className="text-xs font-semibold tracking-wider uppercase"
                style={{ color: "var(--lavender)" }}
              >
                Team
              </h2>
              <div className="flex flex-col gap-2">
                <span
                  className="py-1 text-sm font-medium"
                  style={{ color: "var(--starlight)" }}
                >
                  Souyoku
                </span>
                {TEAM_MEMBERS.map((member) => (
                  <span
                    key={member}
                    className="py-1 text-sm"
                    style={{ color: "var(--lavender)" }}
                  >
                    {member}
                  </span>
                ))}
              </div>
            </div>
          </nav>
        </motion.div>
      </div>
    </footer>
  );
}
