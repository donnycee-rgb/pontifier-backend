import { Router } from "express";
import * as dashboardController from "../controllers/dashboard.controller.js";
import * as analyticsDeep from "../controllers/analyticsDeep.controller.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireFullAccess } from "../middleware/firstLogin.middleware.js";
import { isAdmin } from "../middleware/role.middleware.js";

const router = Router();

router.use(requireAuth, requireFullAccess, isAdmin);

router.get("/stats", dashboardController.getStats);
router.get("/college-breakdown", dashboardController.getCollegeBreakdown);
router.get("/daily-activity", dashboardController.getDailyActivity);
router.get("/recent-activity", dashboardController.getRecentActivity);

router.get("/top-canvassers", dashboardController.getTopCanvassers);

// Analytics page
router.get("/best-days", dashboardController.getBestDays);
router.get("/college-responsiveness", dashboardController.getCollegeResponsiveness);
router.get("/team-performance", dashboardController.getTeamPerformance);

// Deep analytics (election math, pipeline, timing, calibration, channels)
router.get("/election-math", analyticsDeep.getElectionMath);
router.get("/pipeline", analyticsDeep.getPipeline);
router.get("/timing", analyticsDeep.getTiming);
router.get("/calibration", analyticsDeep.getCalibration);
router.get("/channels", analyticsDeep.getChannels);
export default router;
