
//import { Util } from "./util.ts";
/*
import * as Sentry from "@sentry/node";
Sentry.init({
  dsn: "https://d2ae6065a84a82e97b76b2bde49cbc8e@o4511586682732544.ingest.de.sentry.io/4511586686402640",
  enableLogs: true,
  beforeSendLog: (log) => {
    if (log.attributes?.["sentry.origin"] == "auto.electron.events")
      return null;
    console.log(log);
    return log;
  },
});
Sentry.setUser({
  identifier: Util.getDeviceId(),
});
(globalThis as any)._sentry_logger = Sentry.logger;
*/
