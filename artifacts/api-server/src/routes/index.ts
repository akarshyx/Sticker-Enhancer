import { Router, type IRouter } from "express";
import healthRouter from "./health";
import stickersRouter from "./stickers";
import telegramRouter from "./telegram";

const router: IRouter = Router();

router.use(healthRouter);
router.use(stickersRouter);
router.use(telegramRouter);

export default router;
