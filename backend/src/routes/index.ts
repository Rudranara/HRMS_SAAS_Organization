
import { Router } from "express";

import signInRoutes from "../modules/sign-in/sign-in.routes.js";
import passwordResetRoutes from "../modules/password-reset/password-reset.routes.js";
import emailVerificationRoutes from "../modules/email-verification/email-verification.routes.js";
import signupPasswordRoutes from "../modules/signup/signup-password.routes.js";
import signupDetailsRoutes from "../modules/signup/signup-details.routes.js";
import onboardingRoutes from "../modules/onboarding/onboarding.routes.js";
import googleSignupRoutes from "../modules/google-signup/google-signup.routes.js";
import profileRefreshRoutes from "../modules/onboarding/profile-refresh.routes.js";

const router = Router();

router.use("/auth/google", googleSignupRoutes);
router.use("/auth/refresh", profileRefreshRoutes);
router.use("/sign-in", signInRoutes);
router.use("/password-reset", passwordResetRoutes);
router.use("/signup/email", emailVerificationRoutes);
router.use("/signup/password", signupPasswordRoutes);
router.use("/signup/personal-details", signupDetailsRoutes);
router.use("/onboarding", onboardingRoutes);

export default router;
