"use client";

import type { ReactNode } from "react";
import { LazyMotion } from "motion/react";

const loadFeatures = () => import("./motion-features").then((mod) => mod.default);

/**
 * Animations use the small `m` components (`import * as m from "motion/react-m"`), and the animation engine is fetched
 * after the page loads. `strict` makes a stray full `motion.*` component throw in development, so the saving cannot
 * quietly come back.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={loadFeatures} strict>
      {children}
    </LazyMotion>
  );
}
