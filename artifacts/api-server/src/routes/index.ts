import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import emailAuthRouter from "./email-auth";
import lenogAuthRouter from "./lenog-auth";
import tasksRouter from "./tasks";
import departmentsRouter from "./departments";
import usersRouter from "./users";
import attendanceRouter from "./attendance";
import parkingLotArchiveRouter from "./parkingLotArchive";
import roleAccessRouter from "./roleAccess";
import accessRequestsRouter from "./accessRequests";
import notificationsRouter from "./notifications";
import strategicDataRouter from "./strategic-data";
import storageRouter from "./storage";
import progressSnapshotsRouter from "./progress-snapshots";
import apProgressHistoryRouter from "./ap-progress-history";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(emailAuthRouter);
router.use(lenogAuthRouter);
router.use(tasksRouter);
router.use(departmentsRouter);
router.use(usersRouter);
router.use(attendanceRouter);
router.use(parkingLotArchiveRouter);
router.use(roleAccessRouter);
router.use(accessRequestsRouter);
router.use(notificationsRouter);
router.use(strategicDataRouter);
router.use(storageRouter);
router.use(progressSnapshotsRouter);
router.use(apProgressHistoryRouter);

export default router;
