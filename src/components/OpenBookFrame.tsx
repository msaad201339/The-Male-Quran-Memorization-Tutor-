import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { playPageFlipSound } from '../lib/pageFlipSound';

interface OpenBookFrameProps {
  /** Active Mushaf page number (1..604) used to compute realistic RTL paper stack thickness */
  pageNumber: number;
  /** True when rendering a 2-page spread, false for single-page view */
  isSpread: boolean;
  /** Active page background hex so layered paper edges match the chosen paper stock */
  pageBg: string;
  /** Dark reading mode flag */
  darkMode: boolean;
  /** Currently displayed page numbers ([right, left] in spread mode, or [page] in single mode) */
  displayedPages?: number[];
  /** Renders any Mushaf page synchronously from cache so real verses appear on the bending turning leaf */
  renderPage?: (pageNum: number, side: 'right' | 'left' | 'single') => ReactNode;
  /** When true (mobile fullscreen), removes outer hardcover rim, shadows, and paper stacks for zero-margin viewing */
  frameless?: boolean;
  /** Fallback static children when renderPage is not provided */
  children?: ReactNode;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function mixHex(hex: string, targetHex: string, ratio: number): string {
  const parse = (h: string): [number, number, number] | null => {
    const clean = h.trim().replace('#', '');
    const full =
      clean.length === 3
        ? clean
            .split('')
            .map((c) => c + c)
            .join('')
        : clean;
    if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const a = parse(hex);
  const b = parse(targetHex);
  if (!a || !b) return hex;
  const r = Math.round(a[0] + (b[0] - a[0]) * ratio);
  const g = Math.round(a[1] + (b[1] - a[1]) * ratio);
  const bl = Math.round(a[2] + (b[2] - a[2]) * ratio);
  return `rgb(${r}, ${g}, ${bl})`;
}

interface FlipState {
  seq: number;
  dir: 'next' | 'prev';
  isSpread: boolean;
  fromPages: number[];
  toPages: number[];
}

/**
 * Realistic Open Hardcover Mushaf Wrapper:
 * - Dynamic RTL layered paper stacks (right stack grows p.1 -> p.604, left stack shrinks)
 * - Soft curved paper-arch light & concave center gutter shadow
 * - Delicate Smythe-sewn binding stitch marks & woven headbands at the spine
 * - True two-sided bending 3D turning leaf showing the REAL Quran verses on both faces while flipping
 * - Moving specular curl ridge, bottom-corner flex shadow, cast shadow over resting pages, and uncover shadow
 */
export function OpenBookFrame({
  pageNumber,
  isSpread,
  pageBg,
  darkMode,
  displayedPages,
  renderPage,
  frameless = false,
  children,
}: OpenBookFrameProps) {
  const currentPagesKey = displayedPages ? displayedPages.join(',') : String(pageNumber);
  const prevRef = useRef<{ pageNumber: number; isSpread: boolean; pages: number[] }>({
    pageNumber,
    isSpread,
    pages: displayedPages ? [...displayedPages] : [pageNumber],
  });
  const timerRef = useRef<number | null>(null);
  const [flip, setFlip] = useState<FlipState | null>(null);

  useLayoutEffect(() => {
    const prev = prevRef.current;
    const nextPages = displayedPages ? [...displayedPages] : [pageNumber];

    // Skip animation when toggling between 1-page and 2-page spread modes
    if (prev.isSpread !== isSpread || prev.pages.length !== nextPages.length) {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setFlip(null);
      prevRef.current = { pageNumber, isSpread, pages: nextPages };
      return;
    }

    const samePages =
      prev.pages.length === nextPages.length &&
      prev.pages.every((p, i) => p === nextPages[i]);

    if (!samePages && prev.pageNumber !== pageNumber) {
      const dir: 'next' | 'prev' = pageNumber > prev.pageNumber ? 'next' : 'prev';
      const fromPages = [...prev.pages];
      prevRef.current = { pageNumber, isSpread, pages: nextPages };

      if (timerRef.current) window.clearTimeout(timerRef.current);

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        setFlip(null);
        return;
      }

      playPageFlipSound(dir, isSpread);

      setFlip((cur) => ({
        seq: (cur?.seq ?? 0) + 1,
        dir,
        isSpread,
        fromPages,
        toPages: nextPages,
      }));

      const durationMs = isSpread ? 840 : 700;
      timerRef.current = window.setTimeout(() => {
        setFlip(null);
        timerRef.current = null;
      }, durationMs);
    } else {
      prevRef.current = { pageNumber, isSpread, pages: nextPages };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPagesKey, pageNumber, isSpread]);

  useLayoutEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Arabic RTL progression: p.1 = right thin / left thick; p.604 = right thick / left thin
  const progress = clamp((pageNumber - 1) / 603, 0, 1);
  const maxStackPx = isSpread ? 18 : 6;
  const minStackPx = isSpread ? 3 : 2;
  const rightStackPx = Math.round(minStackPx + progress * (maxStackPx - minStackPx));
  const leftStackPx = Math.round(minStackPx + (1 - progress) * (maxStackPx - minStackPx));

  const isOddSingle = !isSpread && pageNumber % 2 === 1;
  const showRightStack = !frameless && (isSpread || isOddSingle);
  const showLeftStack = !frameless && (isSpread || !isOddSingle);

  const leafLight = darkMode ? mixHex(pageBg, '#3b4e47', 0.35) : mixHex(pageBg, '#ffffff', 0.25);
  const leafMid = darkMode ? mixHex(pageBg, '#070b0a', 0.35) : mixHex(pageBg, '#9e8c6a', 0.3);
  const leafDark = darkMode ? mixHex(pageBg, '#030505', 0.6) : mixHex(pageBg, '#6e5c3e', 0.42);
  const turningEdgeBorder = darkMode
    ? 'rgba(200, 158, 74, 0.32)'
    : 'rgba(130, 110, 78, 0.34)';

  const coverRimBg = darkMode
    ? 'linear-gradient(180deg, #1b2823 0%, #131e1a 50%, #0e1714 100%)'
    : 'linear-gradient(180deg, #cfc7b6 0%, #c1b8a5 50%, #b3aa96 100%)';
  const coverBorder = darkMode ? 'rgba(200, 158, 74, 0.2)' : 'rgba(110, 96, 70, 0.32)';

  const rightStackStyle = {
    width: `${rightStackPx}px`,
    backgroundImage: `repeating-linear-gradient(90deg, ${leafLight} 0px, ${leafLight} 1px, ${leafMid} 1px, ${leafMid} 2px, ${leafDark} 2px, ${leafDark} 2.6px), linear-gradient(270deg, ${leafDark} 0%, transparent 45%, rgba(0,0,0,0.16) 100%)`,
    boxShadow: darkMode
      ? 'inset 2px 0 4px rgba(0,0,0,0.55)'
      : 'inset 2px 0 5px rgba(55,42,24,0.22)',
  };

  const leftStackStyle = {
    width: `${leftStackPx}px`,
    backgroundImage: `repeating-linear-gradient(90deg, ${leafDark} 0px, ${leafDark} 0.6px, ${leafMid} 0.6px, ${leafMid} 1.6px, ${leafLight} 1.6px, ${leafLight} 2.6px), linear-gradient(90deg, ${leafDark} 0%, transparent 45%, rgba(0,0,0,0.16) 100%)`,
    boxShadow: darkMode
      ? 'inset -2px 0 4px rgba(0,0,0,0.55)'
      : 'inset -2px 0 5px rgba(55,42,24,0.22)',
  };

  const stitchCount = 7;

  // Determine exact pages for resting underneath spread vs. turning 3D leaf
  const hasRealRender = Boolean(renderPage && flip && flip.fromPages.length > 0 && flip.toPages.length > 0);
  const isSpreadFlip = Boolean(hasRealRender && isSpread && flip?.isSpread && flip.fromPages.length === 2 && flip.toPages.length === 2);
  const isSingleFlip = Boolean(hasRealRender && !isSpread && !flip?.isSpread);

  const spreadBaseRight = isSpreadFlip && flip
    ? flip.dir === 'next'
      ? flip.fromPages[0] // Old right stays pinned until turning leaf lands on top of it
      : flip.toPages[0] // New right is already revealed underneath
    : undefined;
  const spreadBaseLeft = isSpreadFlip && flip
    ? flip.dir === 'next'
      ? flip.toPages[1] // New left is already revealed underneath
      : flip.fromPages[1] // Old left stays pinned until turning leaf lands on top of it
    : undefined;

  const leafFrontPage = isSpreadFlip && flip
    ? flip.dir === 'next'
      ? flip.fromPages[1] // Turning left leaf front face (e.g. page 2)
      : flip.fromPages[0] // Turning right leaf front face (e.g. page 3)
    : undefined;
  const leafBackPage = isSpreadFlip && flip
    ? flip.dir === 'next'
      ? flip.toPages[0] // Lands onto right stack (e.g. page 3)
      : flip.toPages[1] // Lands onto left stack (e.g. page 2)
    : undefined;

  const singleLeafPage = isSingleFlip && flip
    ? flip.dir === 'next'
      ? flip.fromPages[0]
      : flip.toPages[0]
    : pageNumber;
  const singleLeafIsRight = singleLeafPage % 2 === 1;

  return (
    <div
      className={`${frameless ? '' : 'open-book-enter'} relative w-full select-none`}
      style={
        frameless
          ? undefined
          : {
              filter: darkMode
                ? 'drop-shadow(0 18px 34px rgba(0,0,0,0.72)) drop-shadow(0 4px 10px rgba(0,0,0,0.5))'
                : 'drop-shadow(0 16px 30px rgba(42,32,18,0.24)) drop-shadow(0 4px 10px rgba(42,32,18,0.14))',
            }
      }
    >
      {/* Stationary Clothbound Hardcover Rim (stripped completely in mobile frameless fullscreen) */}
      <div
        className={`relative ${
          frameless
            ? 'rounded-none p-0'
            : `rounded-[8px] sm:rounded-[12px] ${isSpread ? 'p-[5px] sm:p-[7px]' : 'p-[2px] sm:p-[6px]'}`
        }`}
        style={
          frameless
            ? { backgroundColor: pageBg }
            : {
                background: coverRimBg,
                boxShadow: `inset 0 1px 0 rgba(255,255,255,${darkMode ? '0.08' : '0.45'}), inset 0 -1.5px 2px rgba(0,0,0,${darkMode ? '0.55' : '0.2'}), 0 0 0 1px ${coverBorder}`,
              }
        }
      >
        {/* Top & bottom woven spine headbands tucked beneath the center crease */}
        {isSpread && (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-[1px] left-1/2 -translate-x-1/2 w-[26px] sm:w-[34px] h-[6px] rounded-t-sm z-20"
              style={{
                backgroundImage: darkMode
                  ? 'repeating-linear-gradient(90deg, #4b3d26 0px, #4b3d26 2px, #21302a 2px, #21302a 4px)'
                  : 'repeating-linear-gradient(90deg, #b09152 0px, #b09152 2px, #584c3a 2px, #584c3a 4px)',
                opacity: 0.78,
              }}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute bottom-[1px] left-1/2 -translate-x-1/2 w-[26px] sm:w-[34px] h-[6px] rounded-b-sm z-20"
              style={{
                backgroundImage: darkMode
                  ? 'repeating-linear-gradient(90deg, #4b3d26 0px, #4b3d26 2px, #21302a 2px, #21302a 4px)'
                  : 'repeating-linear-gradient(90deg, #b09152 0px, #b09152 2px, #584c3a 2px, #584c3a 4px)',
                opacity: 0.85,
              }}
            />
          </>
        )}

        {/* Inner Open Pages + Layered Paper Stacks Row */}
        <div dir="rtl" className="relative flex items-stretch w-full">
          {/* Right Layered Paper Stack */}
          {showRightStack && (
            <div
              aria-hidden="true"
              className="shrink-0 rounded-r-[4px] my-[2px] transition-[width] duration-500 ease-out"
              style={rightStackStyle}
            />
          )}

          {/* Open Paper Spread / Single Curved Page Viewport */}
          <div
            className={`relative flex-1 min-w-0 ${frameless ? 'rounded-none' : 'rounded-[3px]'}`}
            style={{
              backgroundColor: pageBg,
              perspective: '2400px',
              boxShadow: frameless
                ? undefined
                : darkMode
                  ? 'inset 0 2px 6px rgba(0,0,0,0.45), inset 0 -2px 6px rgba(0,0,0,0.45)'
                  : 'inset 0 2px 7px rgba(80,62,36,0.08), inset 0 -2px 7px rgba(80,62,36,0.09)',
            }}
          >
            {/* Resting Underlying Page Content */}
            <div className={`relative w-full overflow-hidden ${frameless ? 'rounded-none' : 'rounded-[3px]'}`}>
              {isSpreadFlip && renderPage && spreadBaseRight !== undefined && spreadBaseLeft !== undefined ? (
                <div className="w-full grid grid-cols-2 gap-0 pointer-events-none">
                  <div className="relative min-w-0">
                    {renderPage(spreadBaseRight, 'right')}
                    {flip?.dir === 'prev' && (
                      <div
                        key={`uncover-r-${flip.seq}`}
                        aria-hidden="true"
                        className="open-book-uncover-diag-prev pointer-events-none absolute inset-0"
                        style={{
                          background: 'linear-gradient(232deg, rgba(28,20,10,0.44) 0%, rgba(28,20,10,0.16) 55%, rgba(28,20,10,0.34) 100%)',
                        }}
                      />
                    )}
                  </div>
                  <div className="relative min-w-0">
                    {renderPage(spreadBaseLeft, 'left')}
                    {flip?.dir === 'next' && (
                      <div
                        key={`uncover-l-${flip.seq}`}
                        aria-hidden="true"
                        className="open-book-uncover-diag-next pointer-events-none absolute inset-0"
                        style={{
                          background: 'linear-gradient(128deg, rgba(28,20,10,0.44) 0%, rgba(28,20,10,0.16) 55%, rgba(28,20,10,0.34) 100%)',
                        }}
                      />
                    )}
                  </div>
                </div>
              ) : isSingleFlip && renderPage && flip ? (
                <div className="relative w-full pointer-events-none">
                  {renderPage(flip.dir === 'next' ? flip.toPages[0] : flip.fromPages[0], 'single')}
                  {flip.dir === 'next' && (
                    <div
                      key={`uncover-s-${flip.seq}`}
                      aria-hidden="true"
                      className={`${
                        singleLeafIsRight ? 'open-book-uncover-diag-prev' : 'open-book-uncover-diag-next'
                      } pointer-events-none absolute inset-0`}
                      style={{
                        background: singleLeafIsRight
                          ? 'linear-gradient(232deg, rgba(28,20,10,0.42) 0%, rgba(28,20,10,0.16) 52%, rgba(28,20,10,0.36) 100%)'
                          : 'linear-gradient(128deg, rgba(28,20,10,0.42) 0%, rgba(28,20,10,0.16) 52%, rgba(28,20,10,0.36) 100%)',
                      }}
                    />
                  )}
                </div>
              ) : (
                children
              )}
            </div>

            {/* Curved Page Arch Lighting + Deep Center Spine Gutter Crease (Spread Mode) */}
            {isSpread ? (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-1/2 z-10"
                  style={{
                    background: darkMode
                      ? 'linear-gradient(90deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.28) 5%, rgba(0,0,0,0.06) 13%, rgba(255,255,255,0.03) 34%, rgba(0,0,0,0) 68%, rgba(0,0,0,0.12) 100%)'
                      : 'linear-gradient(90deg, rgba(48,36,20,0.28) 0%, rgba(48,36,20,0.13) 4.5%, rgba(48,36,20,0.035) 12%, rgba(255,255,255,0.18) 32%, rgba(255,255,255,0) 66%, rgba(60,46,26,0.06) 100%)',
                  }}
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-1/2 z-10"
                  style={{
                    background: darkMode
                      ? 'linear-gradient(270deg, rgba(0,0,0,0.62) 0%, rgba(0,0,0,0.28) 5%, rgba(0,0,0,0.06) 13%, rgba(255,255,255,0.03) 34%, rgba(0,0,0,0) 68%, rgba(0,0,0,0.12) 100%)'
                      : 'linear-gradient(270deg, rgba(48,36,20,0.28) 0%, rgba(48,36,20,0.13) 4.5%, rgba(48,36,20,0.035) 12%, rgba(255,255,255,0.18) 32%, rgba(255,255,255,0) 66%, rgba(60,46,26,0.06) 100%)',
                  }}
                />

                {/* Physical Moving Cast Shadow sweeping over the resting spread */}
                {flip && isSpreadFlip && (
                  <div
                    key={`cast-${flip.seq}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 left-[22%] w-[56%] z-20 ${
                      flip.dir === 'next' ? 'open-book-cast-next' : 'open-book-cast-prev'
                    }`}
                    style={{
                      background:
                        'linear-gradient(90deg, rgba(0,0,0,0) 0%, rgba(26,18,8,0.32) 45%, rgba(26,18,8,0.48) 54%, rgba(0,0,0,0) 100%)',
                    }}
                  />
                )}

                {/* Crisp central binding crease hairline */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-[1.5px] z-20"
                  style={{
                    background: darkMode
                      ? 'linear-gradient(180deg, rgba(0,0,0,0.8) 0%, rgba(0,0,0,0.55) 50%, rgba(0,0,0,0.8) 100%)'
                      : 'linear-gradient(180deg, rgba(58,44,24,0.42) 0%, rgba(58,44,24,0.22) 50%, rgba(58,44,24,0.42) 100%)',
                  }}
                />
                {/* Delicate Smythe-sewn binding thread stitches along the spine fold */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-[6%] left-1/2 -translate-x-1/2 flex flex-col justify-between items-center z-20"
                >
                  {Array.from({ length: stitchCount }).map((_, idx) => (
                    <span
                      key={idx}
                      className="block w-[1.5px] h-[14px] sm:h-[20px] rounded-full"
                      style={{
                        backgroundColor: darkMode ? 'rgba(199,174,115,0.34)' : 'rgba(92,74,48,0.48)',
                        boxShadow: darkMode ? 'none' : '0 0 1px rgba(255,255,255,0.55)',
                      }}
                    />
                  ))}
                </div>

                {/* Hinged Two-Sided 3D Bending Leaf Showing the REAL Quran Verses on Both Faces */}
                {isSpreadFlip && flip && renderPage && leafFrontPage !== undefined && leafBackPage !== undefined && (
                  <div
                    key={`leaf-${flip.seq}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 w-1/2 z-30 ${
                      flip.dir === 'next'
                        ? 'left-0 open-book-leaf-next'
                        : 'left-1/2 open-book-leaf-prev'
                    }`}
                  >
                    {/* FRONT FACE (0° -> 90°): Outgoing page with REAL verses bending upward */}
                    <div
                      className="open-book-face absolute inset-0 overflow-hidden"
                      style={{
                        backgroundColor: pageBg,
                        borderLeft: flip.dir === 'next' ? `1.5px solid ${turningEdgeBorder}` : undefined,
                        borderRight: flip.dir === 'prev' ? `1.5px solid ${turningEdgeBorder}` : undefined,
                        borderRadius: flip.dir === 'next' ? '4px 0 0 4px' : '0 4px 4px 0',
                        boxShadow: darkMode
                          ? '0 16px 38px rgba(0,0,0,0.58)'
                          : '0 18px 34px rgba(42,30,14,0.24)',
                      }}
                    >
                      {renderPage(leafFrontPage, flip.dir === 'next' ? 'left' : 'right')}
                      {/* Diagonal cylindrical paper-bend crease shadow climbing from bottom corner */}
                      <div
                        className="open-book-leaf-shade-front absolute inset-0"
                        style={{
                          background:
                            flip.dir === 'next'
                              ? 'linear-gradient(128deg, rgba(28,20,10,0.26) 0%, rgba(255,255,255,0.28) 28%, rgba(28,20,10,0.08) 64%, rgba(28,20,10,0.4) 100%)'
                              : 'linear-gradient(232deg, rgba(28,20,10,0.26) 0%, rgba(255,255,255,0.28) 28%, rgba(28,20,10,0.08) 64%, rgba(28,20,10,0.4) 100%)',
                        }}
                      />
                      {/* Moving diagonal specular highlight ridge tracing the bowed bottom-up curl wave */}
                      <div
                        className={`${
                          flip.dir === 'next'
                            ? 'open-book-curl-ridge-next'
                            : 'open-book-curl-ridge-prev'
                        } absolute -inset-[25%]`}
                        style={{
                          background: darkMode
                            ? 'linear-gradient(128deg, transparent 36%, rgba(255,248,225,0.14) 50%, rgba(0,0,0,0.24) 60%, transparent 72%)'
                            : 'linear-gradient(128deg, transparent 36%, rgba(255,255,255,0.56) 48%, rgba(80,60,30,0.16) 59%, transparent 72%)',
                        }}
                      />
                      {/* Pronounced bottom-outer corner finger-lift bend shadow */}
                      <div
                        className="absolute inset-0"
                        style={{
                          background:
                            flip.dir === 'next'
                              ? 'radial-gradient(ellipse at 0% 100%, rgba(30,20,10,0.28) 0%, rgba(30,20,10,0.08) 28%, transparent 56%)'
                              : 'radial-gradient(ellipse at 100% 100%, rgba(30,20,10,0.28) 0%, rgba(30,20,10,0.08) 28%, transparent 56%)',
                        }}
                      />
                    </div>

                    {/* BACK FACE (90° -> 180°): Incoming page with REAL verses curling smoothly flat */}
                    <div
                      className="open-book-face-back absolute inset-0 overflow-hidden"
                      style={{
                        backgroundColor: pageBg,
                        borderRight: flip.dir === 'next' ? `1.5px solid ${turningEdgeBorder}` : undefined,
                        borderLeft: flip.dir === 'prev' ? `1.5px solid ${turningEdgeBorder}` : undefined,
                        borderRadius: flip.dir === 'next' ? '0 4px 4px 0' : '4px 0 0 4px',
                        boxShadow: darkMode
                          ? '0 16px 38px rgba(0,0,0,0.58)'
                          : '0 18px 34px rgba(42,30,14,0.22)',
                      }}
                    >
                      {renderPage(leafBackPage, flip.dir === 'next' ? 'right' : 'left')}
                      {/* Soft diagonal light settle on the landing back face */}
                      <div
                        className="open-book-leaf-shade-back absolute inset-0"
                        style={{
                          background:
                            flip.dir === 'next'
                              ? 'linear-gradient(232deg, rgba(28,20,10,0.28) 0%, rgba(255,255,255,0.24) 30%, rgba(28,20,10,0.34) 100%)'
                              : 'linear-gradient(128deg, rgba(28,20,10,0.28) 0%, rgba(255,255,255,0.24) 30%, rgba(28,20,10,0.34) 100%)',
                        }}
                      />
                      {/* Moving diagonal specular highlight ridge as the back face uncurls flat */}
                      <div
                        className={`${
                          flip.dir === 'next'
                            ? 'open-book-curl-ridge-prev'
                            : 'open-book-curl-ridge-next'
                        } absolute -inset-[25%]`}
                        style={{
                          background: darkMode
                            ? 'linear-gradient(232deg, transparent 36%, rgba(255,248,225,0.14) 50%, rgba(0,0,0,0.2) 60%, transparent 72%)'
                            : 'linear-gradient(232deg, transparent 36%, rgba(255,255,255,0.5) 48%, rgba(80,60,30,0.12) 59%, transparent 72%)',
                        }}
                      />
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* Single-Page Mode: respects exact right (odd) vs left (even) physical spine side */
              <>
                {!frameless && (
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-y-0 z-10 w-[18%] ${
                      isOddSingle ? 'left-0' : 'right-0'
                    }`}
                    style={{
                      background: isOddSingle
                        ? darkMode
                          ? 'linear-gradient(90deg, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.14) 28%, rgba(0,0,0,0) 100%)'
                          : 'linear-gradient(90deg, rgba(48,36,20,0.24) 0%, rgba(48,36,20,0.08) 28%, rgba(255,255,255,0) 100%)'
                        : darkMode
                          ? 'linear-gradient(270deg, rgba(0,0,0,0.52) 0%, rgba(0,0,0,0.14) 28%, rgba(0,0,0,0) 100%)'
                          : 'linear-gradient(270deg, rgba(48,36,20,0.24) 0%, rgba(48,36,20,0.08) 28%, rgba(255,255,255,0) 100%)',
                    }}
                  />
                )}
                {isSingleFlip && flip && renderPage && (
                  <div
                    key={`single-leaf-${flip.seq}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 z-30 overflow-hidden ${
                      frameless ? 'rounded-none' : 'rounded-[3px]'
                    } ${
                      singleLeafIsRight
                        ? flip.dir === 'next'
                          ? 'open-book-single-right-peel-next'
                          : 'open-book-single-right-close-prev'
                        : flip.dir === 'next'
                          ? 'open-book-single-peel-next'
                          : 'open-book-single-close-prev'
                    }`}
                    style={{
                      backgroundColor: pageBg,
                      borderLeft: singleLeafIsRight ? undefined : `1.5px solid ${turningEdgeBorder}`,
                      borderRight: singleLeafIsRight ? `1.5px solid ${turningEdgeBorder}` : undefined,
                      boxShadow: singleLeafIsRight
                        ? darkMode
                          ? '14px 10px 34px rgba(0,0,0,0.62)'
                          : '14px 12px 30px rgba(42,30,14,0.26)'
                        : darkMode
                          ? '-14px 10px 34px rgba(0,0,0,0.62)'
                          : '-14px 12px 30px rgba(42,30,14,0.26)',
                    }}
                  >
                    {renderPage(singleLeafPage, 'single')}
                    {/* Diagonal cylindrical fold shading matched to right (odd) vs left (even) page */}
                    <div
                      className={
                        flip.dir === 'next'
                          ? 'open-book-leaf-shade-front absolute inset-0'
                          : 'open-book-leaf-shade-back absolute inset-0'
                      }
                      style={{
                        background: singleLeafIsRight
                          ? 'linear-gradient(232deg, rgba(28,20,10,0.28) 0%, rgba(255,255,255,0.32) 28%, rgba(28,20,10,0.08) 64%, rgba(28,20,10,0.36) 100%)'
                          : 'linear-gradient(128deg, rgba(28,20,10,0.28) 0%, rgba(255,255,255,0.32) 28%, rgba(28,20,10,0.08) 64%, rgba(28,20,10,0.36) 100%)',
                      }}
                    />
                    <div
                      className={`${
                        singleLeafIsRight
                          ? flip.dir === 'next'
                            ? 'open-book-curl-ridge-prev'
                            : 'open-book-curl-ridge-next'
                          : flip.dir === 'next'
                            ? 'open-book-curl-ridge-next'
                            : 'open-book-curl-ridge-prev'
                      } absolute -inset-[25%]`}
                      style={{
                        background: singleLeafIsRight
                          ? darkMode
                            ? 'linear-gradient(232deg, transparent 36%, rgba(255,248,225,0.14) 50%, transparent 70%)'
                            : 'linear-gradient(232deg, transparent 36%, rgba(255,255,255,0.52) 48%, rgba(80,60,30,0.14) 60%, transparent 72%)'
                          : darkMode
                            ? 'linear-gradient(128deg, transparent 36%, rgba(255,248,225,0.14) 50%, transparent 70%)'
                            : 'linear-gradient(128deg, transparent 36%, rgba(255,255,255,0.52) 48%, rgba(80,60,30,0.14) 60%, transparent 72%)',
                      }}
                    />
                    <div
                      className="absolute inset-0"
                      style={{
                        background: singleLeafIsRight
                          ? 'radial-gradient(ellipse at 100% 100%, rgba(30,20,10,0.28) 0%, rgba(30,20,10,0.08) 28%, transparent 56%)'
                          : 'radial-gradient(ellipse at 0% 100%, rgba(30,20,10,0.28) 0%, rgba(30,20,10,0.08) 28%, transparent 56%)',
                      }}
                    />
                  </div>
                )}
              </>
            )}
          </div>

          {/* Left Layered Paper Stack */}
          {showLeftStack && (
            <div
              aria-hidden="true"
              className="shrink-0 rounded-l-[4px] my-[2px] transition-[width] duration-500 ease-out"
              style={leftStackStyle}
            />
          )}
        </div>
      </div>
    </div>
  );
}
