
import { Router } from "express";

import healthRoutes from "../modules/health/health.routes.js";
import signInRoutes from "../modules/sign-in/sign-in.routes.js";
import passwordResetRoutes from "../modules/password-reset/password-reset.routes.js";
import emailVerificationRoutes from "../modules/email-verification/email-verification.routes.js";
import signupPasswordRoutes from "../modules/signup/signup-password.routes.js";
import signupDetailsRoutes from "../modules/signup/signup-details.routes.js";

const router = Router();

router.use("/health", healthRoutes);
router.use("/sign-in", signInRoutes);
router.use("/password-reset", passwordResetRoutes);
router.use("/signup/email", emailVerificationRoutes);
router.use("/signup/password", signupPasswordRoutes);
router.use("/signup/personal-details", signupDetailsRoutes);

export default router;
