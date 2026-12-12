ALTER TABLE `signup_passwords`
    ADD COLUMN `onboardingSetupOnly` BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE `signup_totp_enrollments`
    ADD COLUMN `requiresPasskeyVerification` BOOLEAN NOT NULL DEFAULT false;
