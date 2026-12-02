import app from "./app";
import { logger } from "./lib/logger";
import { startOdosSyncTimer } from "./lib/odos-sync";
import { startSessionPurgeTimer } from "./lib/auth";
import { purgeOldDeletedTasks } from "./lib/task-recycle";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
  startOdosSyncTimer();
  startSessionPurgeTimer(
    (count) => logger.info({ count }, "Purged expired sessions"),
    (err) => logger.warn({ err }, "Session purge failed"),
  );
  const purgeDeletedTasks = () =>
    purgeOldDeletedTasks().then(
      (count) => { if (count > 0) logger.info({ count }, "Purged deleted tasks older than 30 days"); },
      (err) => logger.warn({ err }, "Deleted task purge failed"),
    );
  purgeDeletedTasks();
  setInterval(purgeDeletedTasks, 60 * 60 * 1000).unref();
});
