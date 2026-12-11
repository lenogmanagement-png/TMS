import express, { type Express } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";
import { authMiddleware } from "./middlewares/authMiddleware";
import { tutorialWriteGuard } from "./middlewares/tutorial";
import { createLenogIntegrationInboundRouter } from "./routes/lenog-integration";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors({ credentials: true, origin: true }));
// Lenog server-to-server calls authenticate with a Bearer JWT only, so they are
// mounted ahead of cookies and session auth.
app.use("/api/lenog-integration/v1", createLenogIntegrationInboundRouter());
app.use(cookieParser());
// While a tutorial lesson runs in this browser, refuse every write except the
// learner's own tutorial progress (the lesson itself runs on dummy data).
app.use(tutorialWriteGuard);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));
app.use(authMiddleware);

app.use("/api", router);

export default app;
