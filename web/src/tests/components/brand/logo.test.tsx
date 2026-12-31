import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { Logo } from "@/components/brand/logo";

const count = (html: string, needle: string) => html.split(needle).length - 1;

describe("Logo「一笔成 M」", () => {
  test("两笔：M 跟随文字色，笔锋使用 Magic.AI 品牌橙", () => {
    const out = renderToStaticMarkup(<Logo size={40} />);
    expect(out).toContain('data-slot="logo"');
    expect(out).toContain('viewBox="0 0 256 256"');
    expect(count(out, "<path")).toBe(2);
    expect(count(out, 'fill="currentColor"')).toBe(1);
    expect(out).toContain("#FF650F");
    expect(out).not.toContain("<rect");
  });

  test("不超过 32px 用 micro 版，33px 起用标准版", () => {
    const small = renderToStaticMarkup(<Logo size={32} />);
    const big = renderToStaticMarkup(<Logo size={33} />);
    expect(small).toContain('data-variant="micro"');
    expect(big).toContain('data-variant="standard"');
    expect(small).not.toBe(big);
  });

  test("bright 用白色笔画（reverse 版），橙色笔锋不变", () => {
    const out = renderToStaticMarkup(<Logo size={40} bright />);
    expect(out).toContain('fill="#FFFFFF"');
    expect(out).toContain("#FF650F");
    expect(out).not.toContain('fill="currentColor"');
  });

  test("animated 拆成光晕、M 笔画、橙色笔锋三层，供加载动画分别驱动", () => {
    const out = renderToStaticMarkup(<Logo size={56} animated />);
    for (const part of ["glow", "left", "beam"]) {
      expect(out).toContain(`data-part="${part}"`);
    }
    expect(out).toContain('data-slot="logo"');
    expect(out).toContain("logo-anim");
  });

  test("animated 每层外面再包一层：退场动画放外层，内层的对焦循环不被打断，退场不会跳回原位", () => {
    const out = renderToStaticMarkup(<Logo size={56} animated />);
    for (const part of ["glow", "left", "beam"]) {
      expect(out).toMatch(new RegExp(`<span[^>]*data-part="${part}"[^>]*><svg`));
    }
  });
});
