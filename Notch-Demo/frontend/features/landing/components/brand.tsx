import Image from "next/image";

/** The four-point spark from the Notch mark. */
export function Spark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="630 215 198 206" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M729.004 215.456 C740.798 275.237 765.129 307.038 827.18 319.209 C764.766 329.132 740.417 366.096 729.274 420.864 C716.29 362.603 693.197 329.657 630.769 319.209 C692.739 306.69 717.22 276.95 729.004 215.456 Z" />
    </svg>
  );
}

/** The wordmark in both brand versions; CSS shows the one that matches the appearance. */
export function Wordmark({ width = 104, priority = false }: { width?: number; priority?: boolean }) {
  const height = Math.round((width * 211) / 777);
  return (
    <span className="nl-wordmark" role="img" aria-label="Notch" style={{ width, height }}>
      <Image className="nl-wordmark__dark" src="/brand/notch-on-dark.svg" alt="" width={width} height={height} priority={priority} />
      <Image className="nl-wordmark__light" src="/brand/notch-on-light.svg" alt="" width={width} height={height} priority={priority} />
    </span>
  );
}
