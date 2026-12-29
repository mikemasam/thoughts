import "./lib/instrument.ts";
import { getStartPort, startServer } from "./lib/http.api.ts";
import { service } from "./service/service.util.ts";
import { args, print_help } from "./lib/args.ts";
import { logger } from "./lib/logger.ts";
import { Util } from "./lib/util.ts";
import { startDesktop } from "./lib/desktop.ts";

function requireService() {
  if (!service) {
    console.error("Background services are not supported on Windows yet.");
    process.exit(1);
  }
  return service;
}

if (args.uninstall) {
  await requireService().uninstall();
  process.exit(0);
} else if (args.restart) {
  const s = await requireService().restart();
  logger.info(s.description);
  process.exit(0);
} else if (args.start) {
  const s = await requireService().start();
  logger.info(s.description);
  process.exit(0);
} else if (args.status) {
  const s = await requireService().status();
  logger.info(s.description);
  process.exit(0);
} else if (args.help) {
  print_help();
  process.exit(0);
} else if (args.logs) {
  console.log(await requireService().logs(200));
  process.exit(0);
} else if (args.version) {
  const version = Util.getVersion();
  console.log(version);
  process.exit(0);
} else if (args.stop) {
  await requireService().stop();
  logger.info(`Service stopped`);
  process.exit(0);
} else if (args.server || args.serve) {
  await startServer();
} else {
  await startDesktop();
}
