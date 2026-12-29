import { createRequire } from "node:module";
import { getStartPort, startServer, stopServer } from "./http.api.ts";

const require = createRequire(import.meta.url);

export async function startDesktop() {
  const { Application }: typeof import("@webviewjs/webview") =
    require("@webviewjs/webview");
  await startServer();
  const app = new Application();
  const win = app.createBrowserWindow({
    title: "Thoughts",
    width: 1000,
    height: 700,
  });
  win.createWebview({ url: `http://localhost:${getStartPort()}` });
  app.run();
  app.on("window-close-requested", () => {
    console.log("closing application");
    stopServer();
    process.exit(0);
  });
  const tray = app.createTrayIcon({
    id: "main",
    //icon: {  width: 16, height: 16 },
    tooltip: "Thoughts",
    title: "Thoughts",
    menu: { items: [{ id: "quit", label: "Quit" }] },
  });
  tray.on("click", (...args) => {
    console.log(args);
  });
}
