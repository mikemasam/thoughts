import { logger } from "./logger.ts";

let startMem: any = null;

function mb(bytes: number): string {
  return (bytes / 1024 / 1024).toFixed(1);
}

function printStats(): void {
  if (!startMem) {
    startMem = process.memoryUsage();
  }
  const mem = process.memoryUsage();

  const heapGrowth = mem.heapUsed - startMem.heapUsed;
  const bufferGrowth = mem.arrayBuffers - startMem.arrayBuffers;
  const rssGrowth = mem.rss - startMem.rss;

  logger.log("app.performance", {
    state:
      `[${Math.floor(process.uptime())}s] ` +
      `Heap ${mb(mem.heapUsed)}MB (${heapGrowth >= 0 ? "+" : ""}${mb(heapGrowth)}MB) | ` +
      `Buffer ${mb(mem.arrayBuffers)}MB (${bufferGrowth >= 0 ? "+" : ""}${mb(bufferGrowth)}MB) | ` +
      `RSS ${mb(mem.rss)}MB (${rssGrowth >= 0 ? "+" : ""}${mb(rssGrowth)}MB)`,
  });
}

export function startStatsLogger() {
  setInterval(printStats, 1000 * 60);
}
