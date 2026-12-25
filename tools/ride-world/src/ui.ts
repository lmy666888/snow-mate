/** Buttons and clock of the sample. The same for both engines. */
import { STYLES } from "./looks";
import type { Camera, ClipData, Engine, Look } from "./types";
const get = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export function run(
  clip: ClipData,
  build: (host: HTMLElement, ready: () => void) => Engine,
) {
  const host = get("world"),
    play = get<HTMLButtonElement>("play"),
    bar = get<HTMLInputElement>("bar"),
    clock = get("clock"),
    rate = get("fps"),
    less = matchMedia("(prefers-reduced-motion: reduce)"),
    fail = (text: string) => {
      get("problem").textContent = text;
      document.body.dataset.state = "failed";
    };
  let engine: Engine,
    now = 0,
    playing = false,
    last = 0,
    look: Look = "sunset",
    camera: Camera = "third";
  const frames: number[] = [];
  const canDraw = () => {
    const canvas = document.createElement("canvas"),
      gl = canvas.getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  };
  if (!canDraw()) return fail("这台设备没有 WebGL，无法播放样片。");
  const press = () => {
    document
      .querySelectorAll<HTMLButtonElement>("[data-look],[data-camera]")
      .forEach((b) =>
        b.setAttribute(
          "aria-pressed",
          String(b.dataset.look === look || b.dataset.camera === camera),
        ),
      );
    document.documentElement.dataset.look = look;
    play.textContent = playing ? "暂停" : now >= clip.seconds ? "重播" : "播放";
  };
  const show = () => {
    engine.draw(now);
    bar.value = String(now);
    clock.textContent = `${now.toFixed(1)} / ${clip.seconds} 秒`;
  };
  function frame(time: number) {
    requestAnimationFrame(frame);
    const passed = time - last;
    last = time;
    if (!playing) return;
    if (passed > 0 && passed < 1000) frames.push(passed);
    now = Math.min(clip.seconds, now + Math.min(passed, 1000) / 1000);
    if (now >= clip.seconds) {
      playing = false;
      press();
      const sorted = [...frames].sort((a, b) => a - b),
        mean = frames.reduce((a, b) => a + b, 0) / frames.length;
      rate.textContent = `整段平均 ${(1000 / mean).toFixed(0)} fps，最慢的 1%：${sorted[Math.floor(sorted.length * 0.99)]!.toFixed(0)} 毫秒`;
    } else if (frames.length % 30 === 0) {
      const recent = frames.slice(-30);
      rate.textContent = `${(30_000 / recent.reduce((a, b) => a + b, 0)).toFixed(0)} fps`;
    }
    show();
  }
  const ready = () => {
    document.body.dataset.state = "ready";
    press();
    show();
    last = performance.now();
    requestAnimationFrame(frame);
  };
  play.onclick = () => {
    if (now >= clip.seconds) now = 0;
    if (!now) frames.length = 0;
    playing = !playing;
    press();
  };
  bar.max = String(clip.seconds);
  bar.oninput = () => {
    now = Number(bar.value);
    frames.length = 0;
    playing = false;
    press();
    show();
  };
  document.addEventListener("click", ({ target }) => {
    const { look: l, camera: c } = (target as HTMLElement).dataset;
    if (l && l in STYLES) engine.look((look = l as Look));
    if (c) engine.camera((camera = c as Camera));
    if (l || c) {
      frames.length = 0;
      press();
      show();
    }
  });
  addEventListener("resize", () => {
    engine.resize();
    show();
  });
  document.addEventListener(
    "visibilitychange",
    () => (last = performance.now()),
  );
  less.addEventListener("change", () => engine.calm(less.matches));
  // For pictures and measurements only
  Object.assign(window, {
    sample: {
      set(options: { look?: Look; camera?: Camera; at?: number }) {
        playing = false;
        if (options.look) engine.look((look = options.look));
        if (options.camera) engine.camera((camera = options.camera));
        now = options.at ?? now;
        press();
        show();
      },
      draw(t: number) {
        engine.draw(t);
        engine.finish();
      },
      size: () => engine.size(),
      dispose: () => engine.dispose(),
    },
  });
  // Lets the browser show the page before the mountain is worked out
  setTimeout(() => {
    try {
      engine = build(host, () => ready());
      engine.look(look);
      engine.camera(camera);
      engine.calm(less.matches);
    } catch (error) {
      fail("样片没有打开。");
      console.error(error);
    }
  }, 60);
}
