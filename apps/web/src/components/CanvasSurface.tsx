import type { CSSProperties, ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { andromedaLightVars } from "./aicanvas/andromeda/components/lib/utils";

/** Local theme bridge: no global reset or changes to the public landing page. */
export function CanvasSurface({ children, className = "" }: { children: ReactNode; className?: string }) {
  const style = {
    ...andromedaLightVars(),
    "--andromeda-theme-text-primary": "#1a1c1c",
    "--andromeda-theme-text-secondary": "#454848",
    "--andromeda-theme-text-muted": "#595c5c",
    "--andromeda-theme-text-faint": "#656868",
    "--andromeda-theme-surface-base": "#ffffff",
    "--andromeda-theme-surface-raised": "#ffffff",
    "--andromeda-theme-accent-100": "#713f00",
    "--andromeda-theme-accent-200": "#854d00",
    "--andromeda-theme-accent-300": "#945600",
    "--andromeda-theme-accent-400": "#a35f00",
    "--andromeda-theme-accent-500": "#ff9902",
    "--andromeda-theme-accent-on": "#1a1c1c",
    "--andromeda-theme-accent-alpha": "#ff99021a",
  } as CSSProperties;
  return <MotionConfig reducedMotion="user"><div className={`canvas-ui ${className}`} style={style}>{children}</div></MotionConfig>;
}
