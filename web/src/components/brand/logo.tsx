import type { SVGProps } from "react";

import { cn } from "@/lib/utils";

/** 品牌规范：16–32 px 的图标用 micro 版（小尺寸笔锋加粗，细节更清楚） */
const MICRO_MAX = 32;

/** Magic.AI「一笔成 M」：笔画 M 用 currentColor 跟随主题，收笔笔锋用品牌橙 #FF650F。 */
const M_MICRO =
  "M6 205C35 145 25 44 81 44Q105 44 105 78V126L167 45Q181 27 205 27H216Q240 27 233.84 50L208.31 145.27 163.88 133.37 182 65.75 117.77 177C99 209.51 68 200 68 169V116C60 173 41 204 6 205Z";
const M_STANDARD =
  "M8 202C35 147 25 44 81 44Q105 44 105 78V126L167 45Q181 27 205 27H216Q240 27 233.84 50L207.28 149.14 162.85 137.24 182 65.75 117.77 177C99 209.51 68 200 68 169V116C57 171 42 198 8 202Z";
const BRUSH_MICRO =
  "M156.64 160.41 201.07 172.31C187 197 215 203 248 207C174 256 100 215 156.64 160.41Z";
const BRUSH_STANDARD =
  "M157.67 156.55 202.1 168.45C187 194 209 204 244 209C168 253 107 209 157.67 156.55Z";
const BRAND_ORANGE = "#FF650F";

type LogoProps = Omit<SVGProps<SVGSVGElement>, "viewBox" | "width" | "height"> & {
  size?: number;
  /** 深色底（登录页舞台等）：笔画用白色，返回 reverse 版（白 + 橙） */
  bright?: boolean;
  /** 加载层使用：拆出光晕、M 笔画和橙色笔锋三层，供 index.css 的 logo-anim-* 驱动 */
  animated?: boolean;
};

/**
 * Magic.AI 品牌标：一笔成 M，手写 M 的收笔处是一支橙色毛笔。
 * 源文件来自品牌包 01-SVG/magic-ai-symbol-primary.svg 和 magic-ai-micro-primary.svg；
 * 浅底用 currentColor 的深色，深底由父级文字色或 bright 转成白色，橙色始终使用品牌色 #FF650F。
 */
export function Logo({
  size = 32,
  bright = false,
  animated = false,
  className,
  ...props
}: LogoProps) {
  const variant = size <= MICRO_MAX && !animated ? "micro" : "standard";
  const mPath = variant === "micro" ? M_MICRO : M_STANDARD;
  const brushPath = variant === "micro" ? BRUSH_MICRO : BRUSH_STANDARD;
  const ink = bright ? "#FFFFFF" : "currentColor";

  if (animated) {
    const layer = "absolute inset-0 size-full overflow-visible";
    return (
      <span
        aria-hidden="true"
        data-slot="logo"
        className={cn("logo-anim relative inline-block shrink-0", className)}
        style={{ width: size, height: size }}
      >
        <span data-part="glow" className={layer}>
          <svg viewBox="0 0 256 256" className={cn(layer, "blur-[6px]")}>
            <path d={brushPath} fill={BRAND_ORANGE} />
          </svg>
        </span>
        <span data-part="left" className={layer}>
          <svg viewBox="0 0 256 256" className={layer}>
            <path d={mPath} fill={ink} />
          </svg>
        </span>
        <span data-part="beam" className={layer}>
          <svg viewBox="0 0 256 256" className={layer}>
            <path d={brushPath} fill={BRAND_ORANGE} />
          </svg>
        </span>
      </span>
    );
  }

  return (
    <svg
      viewBox="0 0 256 256"
      width={size}
      height={size}
      aria-hidden="true"
      data-slot="logo"
      data-variant={variant}
      className={cn("shrink-0", className)}
      {...props}
    >
      <path d={mPath} fill={ink} />
      <path d={brushPath} fill={BRAND_ORANGE} />
    </svg>
  );
}
