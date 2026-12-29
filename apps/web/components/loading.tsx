"use client";

import { useEffect, useState } from "react";

const BARS = 10;

export default function LoadingOverlay({ loading }: { loading: boolean }) {
  if (!loading) return null;
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <style>{`
        @keyframes mac-spin {
          0%   { opacity: 1; height: 20%; }
          100% { opacity: 0.15; height: 12%; }
        }
      `}</style>

      <div className="flex flex-col items-center gap-4 rounded-2xl bg-white/10 px-10 py-8 shadow-2xl ring-1 ring-white/15 backdrop-blur-md">
        <div className="relative h-10 w-10">
          {Array.from({ length: BARS }).map((_, i) => (
            <span
              key={i}
              className="absolute bottom-1/2 left-1/2 w-[3px] rounded-full bg-white"
              style={{
                height: "20%",
                transformOrigin: "50% 250%",
                transform: `rotate(${i * (360 / BARS)}deg)`,
                animation: `mac-spin 1s linear infinite`,
                animationDelay: `${-i * (1 / BARS)}s`,
              }}
            />
          ))}
        </div>
        <LoadingTimer />
      </div>
    </div>
  );
}

function LoadingTimer() {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const start = Date.now();
    const interval = setInterval(() => {
      setSeconds((Date.now() - start) / 1000);
    }, 100);
    return () => clearInterval(interval);
  }, []);

  return (
    <span className="text-sm font-medium tracking-wide text-white/70 tabular-nums">
      {seconds.toFixed(1)}s
    </span>
  );
}
