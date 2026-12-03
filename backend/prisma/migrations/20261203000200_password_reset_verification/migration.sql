ALTER TABLE `email_verification_challenges`
    ADD COLUMN `purpose` ENUM('SIGNUP', 'PASSWORD_RESET') NOT NULL DEFAULT 'SIGNUP';
