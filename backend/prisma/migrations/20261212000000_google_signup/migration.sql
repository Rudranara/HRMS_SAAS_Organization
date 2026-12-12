ALTER TABLE `signup_passwords`
    MODIFY `passwordHash` VARCHAR(255) NULL,
    ADD COLUMN `googleSubject` VARBINARY(255) NULL,
    ADD COLUMN `termsPrivacyAcceptedAt` DATETIME(3) NULL,
    ADD COLUMN `marketingOptInAt` DATETIME(3) NULL,
    ADD UNIQUE INDEX `signup_passwords_googleSubject_key` (`googleSubject`);
