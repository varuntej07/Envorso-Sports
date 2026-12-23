"use client";
import { useEffect, useRef } from "react";
import type { Options, Stadium } from "./scene.ts";

/** Holds the canvas. The scene is plain three.js and knows nothing about React or offers. */
export function Stage({ onReady, onFail, ...options }: Omit<Options, "still" | "clay"> & { onReady(stadium: Stadium): void; onFail(reason: string): void }) {
  const holder = useRef<HTMLDivElement>(null), latest = useRef(options);
  latest.current = options;
  useEffect(() => {
    let stadium: Stadium | undefined, gone = false;
    const canvas = document.createElement("canvas");
    holder.current!.append(canvas);
    const clay = new URLSearchParams(location.search).has("clay");
    (async () => {
      const [{ createStadium }] = await Promise.all([import("./scene.ts"), document.fonts.load('800 40px "Archivo Variable"')]);
      if (gone) return;
      stadium = createStadium(canvas, {
        sold: latest.current.sold, opening: latest.current.opening, photos: latest.current.photos, clay, still: matchMedia("(prefers-reduced-motion: reduce)").matches,
        onHover: (...a) => latest.current.onHover(...a), onPick: (p) => latest.current.onPick(p), onFrame: (p) => latest.current.onFrame(p),
      });
      canvas.classList.add("live");
      if (clay) document.documentElement.classList.add("clay");
      (window as unknown as { stadium: Stadium }).stadium = stadium; // stadium.stats() in the browser console gives the frame rate, as the README says
      onReady(stadium);
    })().catch((error) => { if (!gone) { console.error(error); onFail(error instanceof Error ? error.message : "Unknown error"); } });
    const keys = (e: KeyboardEvent) => {
      if (!clay || !stadium || e.ctrlKey || e.metaKey) return;
      if (e.key.toLowerCase() === "p") void stadium.save("view");
      if (e.key.toLowerCase() === "o") void stadium.saveAll();
    };
    addEventListener("keydown", keys);
    return () => { gone = true; removeEventListener("keydown", keys); stadium?.dispose(); canvas.remove(); };
    // The scene is built once. Later changes go through the object given to onReady.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div className="stage" ref={holder} aria-hidden="true" />;
}
