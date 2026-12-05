"use client";

import { useEffect, useRef } from "react";
import { learningConcepts } from "../demo-data";

type Particle = { x: number; y: number; startX: number; startY: number; z: number; home: number; link: number; pathT: number; phase: number; speed: number; drift: number; radius: number; alpha: number };
type Ripple = { x: number; y: number; start: number };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const smooth = (value: number) => { const t = clamp(value, 0, 1); return t * t * (3 - 2 * t); };
const knowledgeLinks = learningConcepts.flatMap((concept, to) => concept.dependsOn.map((dependency) => ({ from: learningConcepts.findIndex((item) => item.id === dependency), to })));
const randomGenerator = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

function colorChannels(value: string) {
  const hex = value.trim().match(/^#([\da-f]{3}|[\da-f]{6})$/i)?.[1];
  if (hex) { const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex; return [0, 2, 4].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16)); }
  const rgb = value.match(/[\d.]+/g)?.slice(0, 3).map(Number);
  return rgb?.length === 3 ? rgb : [183, 155, 255];
}

/** A procedural, theme-aware particle field that organizes around the live concept map. */
export function HeroCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const scene = canvas?.parentElement;
    if (!canvas || !scene) return;
    const context = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!context) return;
    const ctx = context;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const finePointer = window.matchMedia("(pointer: fine)");
    const random = randomGenerator(73921);
    const particles: Particle[] = [];
    const ripples: Ripple[] = [];
    const pointer = { x: -1000, y: -1000, targetX: -1000, targetY: -1000, down: false };
    const anchors: { x: number; y: number }[] = [];
    const routeLinks = new Set<number>();
    let width = 0; let height = 0; let dpr = 1; let raf = 0; let previous = 0; let elapsed = 0;
    let visible = true; let disposed = false; let scrollProgress = 0; let frameSamples = 0; let slowFrames = 0;
    let rgb = [183, 155, 255];

    const resize = () => {
      const bounds = scene.getBoundingClientRect();
      width = Math.max(1, bounds.width); height = Math.max(1, bounds.height);
      const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.65);
      dpr = Math.min(pixelRatio, width < 600 ? 1.2 : 1.55);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const style = getComputedStyle(scene);
      rgb = colorChannels(style.getPropertyValue("--landing-accent") || "#b79bff");
      const cores = Math.max(2, Math.min(16, navigator.hardwareConcurrency || 4));
      const area = width * height;
      const targetCount = width < 600 ? Math.round(area / 2500) : Math.round(area / (cores >= 12 ? 1200 : cores >= 8 ? 2600 : 3400));
      const count = clamp(targetCount, width < 600 ? 150 : 320, cores >= 8 && area > 1_300_000 ? 2000 : 1100);
      particles.length = 0;
      for (let index = 0; index < count; index++) {
        const isLinked = random() < .76;
        const isNodeParticle = !isLinked && random() < .76;
        const link = isLinked ? Math.floor(random() * knowledgeLinks.length) : -1;
        const home = link >= 0 ? knowledgeLinks[link].from : isNodeParticle ? Math.floor(random() * 5) : -1;
        const pathT = random();
        const startX = random() * width; const startY = random() * height;
        particles.push({ x: startX, y: startY, startX, startY, z: random(), home, link, pathT, phase: random() * Math.PI * 2, speed: .22 + random() * .55, drift: 8 + random() * 42, radius: .45 + random() * 1.35, alpha: .13 + random() * .38 });
      }
      refreshAnchors();
      refreshRoute();
      draw(performance.now(), true);
    };

    const refreshAnchors = () => {
      anchors.length = 0;
      const sceneBounds = scene.getBoundingClientRect();
      const nodes = scene.querySelectorAll<HTMLElement>(".landing__universe-node");
      nodes.forEach((node) => {
        const bounds = node.getBoundingClientRect();
        anchors.push({ x: bounds.left + bounds.width / 2 - sceneBounds.left, y: bounds.top + bounds.height / 2 - sceneBounds.top });
      });
      if (!anchors.length) anchors.push(...[{ x: width * .4, y: height * .4 }, { x: width * .54, y: height * .3 }, { x: width * .68, y: height * .45 }, { x: width * .82, y: height * .32 }, { x: width * .94, y: height * .48 }]);
    };

    const refreshRoute = () => {
      routeLinks.clear();
      const target = scene.querySelector<HTMLElement>(".landing__universe-node.is-recommended");
      const visit = (id: string) => {
        const concept = learningConcepts.find((item) => item.id === id); if (!concept) return;
        for (const dependency of concept.dependsOn) {
          const from = learningConcepts.findIndex((item) => item.id === dependency); const to = learningConcepts.findIndex((item) => item.id === id);
          const edge = knowledgeLinks.findIndex((item) => item.from === from && item.to === to); if (edge >= 0) routeLinks.add(edge);
          visit(dependency);
        }
      };
      const targetId = target?.dataset.conceptId; if (targetId) visit(targetId);
    };

    const updateScroll = () => {
      const bounds = scene.getBoundingClientRect();
      scrollProgress = smooth(clamp(-bounds.top / Math.max(1, bounds.height * .72), 0, 1));
    };
    const updatePointer = (event: PointerEvent) => {
      const bounds = scene.getBoundingClientRect();
      if (event.pointerType === "touch") {
        pointer.targetX = event.clientX - bounds.left; pointer.targetY = event.clientY - bounds.top;
        if (event.type === "pointerdown") ripples.push({ x: pointer.targetX, y: pointer.targetY, start: elapsed });
      } else if (finePointer.matches) {
        pointer.targetX = event.clientX - bounds.left; pointer.targetY = event.clientY - bounds.top;
        if (event.type === "pointerdown") ripples.push({ x: pointer.targetX, y: pointer.targetY, start: elapsed });
      }
      if (ripples.length > 5) ripples.shift();
    };
    const clearPointer = (event: PointerEvent) => { if (event.pointerType === "touch") return; pointer.targetX = -1000; pointer.targetY = -1000; };
    const onThemeChange = () => { rgb = colorChannels(getComputedStyle(scene).getPropertyValue("--landing-accent") || "#b79bff"); };
    const visibilityObserver = new IntersectionObserver((entries) => { visible = entries[0]?.isIntersecting ?? true; if (visible && !media.matches && !disposed && !raf) raf = requestAnimationFrame(frame); });
    visibilityObserver.observe(scene);
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(scene);
    scene.addEventListener("pointermove", updatePointer, { passive: true });
    scene.addEventListener("pointerdown", updatePointer, { passive: true });
    scene.addEventListener("pointerleave", clearPointer, { passive: true });
    window.addEventListener("scroll", updateScroll, { passive: true });
    window.addEventListener("resize", refreshAnchors, { passive: true });
    const themeObserver = new MutationObserver(() => { onThemeChange(); refreshRoute(); });
    themeObserver.observe(scene, { attributes: true, attributeFilter: ["data-landing-theme", "class"], subtree: true });
    window.addEventListener("notch-theme-change", onThemeChange);
    document.addEventListener("visibilitychange", onVisibility);
    media.addEventListener("change", onMotionChange);
    resize(); updateScroll();
    if (!media.matches) raf = requestAnimationFrame(frame);

    function onVisibility() { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (visible && !media.matches) raf = requestAnimationFrame(frame); }
    function onMotionChange() { if (media.matches) { cancelAnimationFrame(raf); raf = 0; draw(performance.now(), true); } else if (visible && !document.hidden) raf = requestAnimationFrame(frame); }

    function frame(now: number) {
      raf = 0;
      if (disposed || !visible || document.hidden || media.matches) return;
      if (previous) {
        const delta = Math.min(50, now - previous);
        elapsed += delta / 1000;
      }
      previous = now;
      const drawStarted = performance.now();
      draw(now, false);
      if (performance.now() - drawStarted > 14) slowFrames++;
      if (++frameSamples >= 45) {
        if (slowFrames > 7 && particles.length > 180) particles.splice(Math.max(180, Math.floor(particles.length * .7)));
        frameSamples = 0; slowFrames = 0;
      }
      raf = requestAnimationFrame(frame);
    }

    function draw(now: number, still: boolean) {
      if (!width || !height) return;
      const time = still ? 0 : elapsed;
      pointer.x += (pointer.targetX - pointer.x) * .075;
      pointer.y += (pointer.targetY - pointer.y) * .075;
      ctx.clearRect(0, 0, width, height);
      const accent = (alpha: number) => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${clamp(alpha, 0, 1)})`;
      const organizeCycle = (Math.sin(time * .26 - Math.PI / 2) + 1) / 2;
      const organize = Math.max(smooth((organizeCycle - .48) / .42) * .72, scrollProgress);
      const pointerX = pointer.x; const pointerY = pointer.y;
      const cellSize = 74;
      const columns = Math.ceil(width / cellSize); const rows = Math.ceil(height / cellSize);
      const grid: number[][] = Array.from({ length: columns * rows }, () => []);

      for (let index = 0; index < particles.length; index++) {
        const p = particles[index];
        const anchor = p.home >= 0 ? anchors[p.home % anchors.length] : { x: p.startX, y: p.startY };
        const phase = p.phase + time * p.speed;
        const flowX = p.startX + Math.sin(phase * .72 + p.z * 8) * p.drift + Math.cos(phase * .32) * p.drift * .45;
        const flowY = p.startY + Math.cos(phase + p.z * 5) * p.drift * .8 + Math.sin(phase * .43) * p.drift * .45;
        const spread = (1 - organize) * (.025 + p.z * .065);
        let structuredX = anchor.x + Math.cos(p.phase * 2.7) * width * spread + Math.sin(time * .35 + p.phase) * 9;
        let structuredY = anchor.y + Math.sin(p.phase * 2.1) * height * spread + Math.cos(time * .3 + p.phase) * 8;
        if (p.link >= 0 && anchors.length > 1) {
          const edge = knowledgeLinks[p.link]; const from = anchors[edge.from % anchors.length]; const to = anchors[edge.to % anchors.length];
          const travel = clamp(p.pathT + Math.sin(time * .34 * p.speed + p.phase) * .12, .02, .98);
          const bend = (from.y + to.y) / 2 + Math.sin(time * .24 + edge.from) * 28;
          const v = 1 - travel; const arcX = v * v * from.x + 2 * v * travel * ((from.x + to.x) / 2) + travel * travel * to.x;
          const arcY = v * v * from.y + 2 * v * travel * bend + travel * travel * to.y;
          const normal = (p.z - .5) * Math.min(width * .06, 74);
          structuredX = arcX + normal * (to.y - from.y) / Math.max(1, Math.hypot(to.x - from.x, to.y - from.y));
          structuredY = arcY - normal * (to.x - from.x) / Math.max(1, Math.hypot(to.x - from.x, to.y - from.y));
        }
        const parallaxX = finePointer.matches ? (pointerX / width - .5) * (1 - p.z) * 25 : 0;
        const parallaxY = finePointer.matches ? (pointerY / height - .5) * (1 - p.z) * 19 : 0;
        const structureWeight = p.link >= 0 ? .84 + organize * .16 : p.home >= 0 ? organize : 0;
        p.x = flowX * (1 - structureWeight) + structuredX * structureWeight + parallaxX;
        p.y = flowY * (1 - structureWeight) + structuredY * structureWeight + parallaxY;
        if (finePointer.matches && pointerX > -100) {
          const dx = p.x - pointerX; const dy = p.y - pointerY; const distance = Math.hypot(dx, dy);
          if (distance < 150 && distance > 0) { const force = (1 - distance / 150) * .11; p.x += dx * force; p.y += dy * force; }
        }
        p.x = ((p.x % (width + 100)) + width + 100) % (width + 100) - 50;
        p.y = ((p.y % (height + 100)) + height + 100) % (height + 100) - 50;
        const gx = clamp(Math.floor(p.x / cellSize), 0, columns - 1); const gy = clamp(Math.floor(p.y / cellSize), 0, rows - 1);
        grid[gy * columns + gx].push(index);
      }

      ctx.lineWidth = .55;
      for (let index = 0; index < particles.length; index++) {
        const p = particles[index]; const gx = clamp(Math.floor(p.x / cellSize), 0, columns - 1); const gy = clamp(Math.floor(p.y / cellSize), 0, rows - 1);
        let connected = 0;
        for (let oy = -1; oy <= 1 && connected < 3; oy++) for (let ox = -1; ox <= 1 && connected < 3; ox++) {
          const nx = gx + ox; const ny = gy + oy;
          if (nx < 0 || ny < 0 || nx >= columns || ny >= rows) continue;
          for (const otherIndex of grid[ny * columns + nx]) {
            if (otherIndex <= index) continue;
            const other = particles[otherIndex]; const distance = Math.hypot(p.x - other.x, p.y - other.y);
            const conceptDistance = Math.abs(p.home - other.home);
            const relation = p.home < 0 || other.home < 0 ? .12 : conceptDistance === 0 ? 1 : conceptDistance === 1 ? .58 : .12;
            const followsSuggested = p.link >= 0 && routeLinks.has(p.link) && other.link === p.link;
            const threshold = 40 + organize * 33;
            if (distance < threshold && (relation > .15 || followsSuggested)) {
              const nearCursor = Math.max(0, 1 - Math.hypot((p.x + other.x) / 2 - pointerX, (p.y + other.y) / 2 - pointerY) / 170);
              ctx.strokeStyle = accent((1 - distance / threshold) * (.11 + organize * .22 + nearCursor * .34) * Math.min(p.alpha + other.alpha, 1) * Math.max(relation, followsSuggested ? 1.3 : 0));
              ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(other.x, other.y); ctx.stroke();
              connected++;
            }
          }
        }
      }

      // Long-range axons echo the real concept sequence and carry travelling energy pulses.
      ctx.lineWidth = 1.2;
      for (let index = 0; index < knowledgeLinks.length; index++) {
        const edge = knowledgeLinks[index]; const from = anchors[edge.from % anchors.length]; const to = anchors[edge.to % anchors.length];
        const isSuggested = routeLinks.has(index);
        const bend = (from.y + to.y) / 2 + Math.sin(time * .28 + index) * 30;
        ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.bezierCurveTo(from.x + (to.x - from.x) * .35, bend, from.x + (to.x - from.x) * .65, bend, to.x, to.y);
        ctx.strokeStyle = accent(isSuggested ? .52 + organize * .26 : .18 + organize * .14); ctx.shadowColor = accent(isSuggested ? .8 : .35); ctx.shadowBlur = isSuggested ? 18 : 7; ctx.setLineDash([2, 12]); ctx.lineDashOffset = -time * (isSuggested ? 18 : 9); ctx.stroke(); ctx.setLineDash([]); ctx.shadowBlur = 0;
        const pulse = (time * .13 + index * .24) % 1;
        const u = pulse; const v = 1 - u;
        const px = v ** 3 * from.x + 3 * v ** 2 * u * (from.x + (to.x - from.x) * .35) + 3 * v * u ** 2 * (from.x + (to.x - from.x) * .65) + u ** 3 * to.x;
        const py = v ** 3 * from.y + 3 * v ** 2 * u * bend + 3 * v * u ** 2 * bend + u ** 3 * to.y;
        ctx.beginPath(); ctx.arc(px, py, (isSuggested ? 2.7 : 1.8) + organize, 0, Math.PI * 2); ctx.fillStyle = accent(isSuggested ? .62 + organize * .28 : .2 + organize * .28); ctx.shadowColor = accent(isSuggested ? .95 : .55); ctx.shadowBlur = isSuggested ? 18 : 9; ctx.fill(); ctx.shadowBlur = 0;
      }

      for (const p of particles) {
        const distance = Math.hypot(p.x - pointerX, p.y - pointerY);
        const glow = finePointer.matches ? Math.max(0, 1 - distance / 135) : 0;
        const radius = p.radius * (.72 + p.z * .85) + glow * 1.7;
        ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = accent(p.alpha * (.38 + p.z * .7) + glow * .7 + organize * .06);
        if (glow > .25) { ctx.shadowColor = accent(glow); ctx.shadowBlur = 8 + glow * 9; }
        ctx.fill(); ctx.shadowBlur = 0;
      }

      for (let index = ripples.length - 1; index >= 0; index--) {
        const ripple = ripples[index]; const age = time - ripple.start;
        if (age > 1.5) { ripples.splice(index, 1); continue; }
        const radius = age * Math.min(width, height) * .42;
        ctx.beginPath(); ctx.arc(ripple.x, ripple.y, radius, 0, Math.PI * 2);
        ctx.strokeStyle = accent((1 - age / 1.5) * .48); ctx.lineWidth = 1.4 * (1 - age / 1.5); ctx.stroke();
        for (const anchor of anchors) {
          const distance = Math.hypot(anchor.x - ripple.x, anchor.y - ripple.y);
          if (Math.abs(distance - radius) < 18) { ctx.beginPath(); ctx.arc(anchor.x, anchor.y, 5 + (18 - Math.abs(distance - radius)) / 2, 0, Math.PI * 2); ctx.fillStyle = accent(.5 * (1 - age / 1.5)); ctx.fill(); }
        }
      }
    }

    return () => {
      disposed = true; cancelAnimationFrame(raf); visibilityObserver.disconnect(); resizeObserver.disconnect();
      scene.removeEventListener("pointermove", updatePointer); scene.removeEventListener("pointerdown", updatePointer); scene.removeEventListener("pointerleave", clearPointer);
      window.removeEventListener("scroll", updateScroll); window.removeEventListener("resize", refreshAnchors); window.removeEventListener("notch-theme-change", onThemeChange);
      document.removeEventListener("visibilitychange", onVisibility); media.removeEventListener("change", onMotionChange); themeObserver.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="landing__hero-canvas" aria-hidden="true" />;
}
