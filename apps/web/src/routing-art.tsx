import { useSyncExternalStore } from "react";
import { motion } from "motion/react";

const nodes = [
  [30, 150],
  [92, 64],
  [208, 64],
  [270, 150],
  [208, 236],
  [92, 236],
];
const x = nodes.map(([x]) => x);
const y = nodes.map(([, y]) => y);
const transition = {
  duration: 5,
  repeat: Infinity,
  repeatDelay: 1,
  ease: "linear",
} as const;

const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
function subscribe(listener: () => void) {
  preference.addEventListener("change", listener);
  return () => preference.removeEventListener("change", listener);
}

export function RoutingArt() {
  const still = useSyncExternalStore(subscribe, () => preference.matches);
  return (
    <svg key={String(still)} aria-hidden="true" viewBox="0 0 300 300">
      <polygon
        points={nodes.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeOpacity=".38"
      />
      {nodes.map(([cx, cy], i) => (
        <g key={cx + "-" + cy}>
          <circle
            cx={cx}
            cy={cy}
            r="10"
            fill="var(--a360-surface)"
            stroke="currentColor"
          />
          <motion.circle
            cx={cx}
            cy={cy}
            r="4"
            fill="var(--a360-secondary)"
            animate={still ? undefined : { r: [4, 9, 4] }}
            transition={{
              duration: 0.65,
              delay: i,
              repeat: Infinity,
              repeatDelay: 5.35,
            }}
          />
        </g>
      ))}
      <motion.g
        initial={{ x: x[0], y: y[0] }}
        animate={still ? undefined : { x, y }}
        transition={transition}
      >
        <rect
          x="-15"
          y="-11"
          width="30"
          height="22"
          rx="5"
          fill="currentColor"
        />
        <path
          d="M-11 -6 L0 2 L11 -6"
          stroke="var(--a360-accent-text)"
          fill="none"
        />
      </motion.g>
    </svg>
  );
}
