ALTER TABLE `signup_passwords`
    ADD COLUMN `onboardingTokenHash` CHAR(64) NULL,
    ADD COLUMN `onboardingExpiresAt` DATETIME(3) NULL,
    ADD UNIQUE INDEX `signup_passwords_onboardingTokenHash_key` (`onboardingTokenHash`);

ALTER TABLE `organizations`
    ADD COLUMN `ownerEmail` VARCHAR(254) NULL,
    ADD COLUMN `website` VARCHAR(2048) NULL,
    ADD COLUMN `industry` VARCHAR(100) NULL,
    ADD COLUMN `teamSize` VARCHAR(30) NULL,
    ADD COLUMN `country` CHAR(2) NULL,
    ADD COLUMN `timeZone` VARCHAR(100) NULL,
    ADD COLUMN `currency` CHAR(3) NULL,
    ADD UNIQUE INDEX `organizations_ownerEmail_key` (`ownerEmail`),
    ADD CONSTRAINT `organizations_ownerEmail_fkey` FOREIGN KEY (`ownerEmail`) REFERENCES `signup_passwords` (`email`) ON DELETE SET NULL ON UPDATE CASCADE;
