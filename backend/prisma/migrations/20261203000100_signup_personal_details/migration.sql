ALTER TABLE `signup_passwords`
    ADD COLUMN `firstName` VARCHAR(100) NULL,
    ADD COLUMN `lastName` VARCHAR(100) NULL,
    ADD COLUMN `phoneNumber` VARCHAR(16) NULL,
    ADD COLUMN `detailsCompletedAt` DATETIME(3) NULL,
    ADD COLUMN `detailsTokenHash` CHAR(64) NULL,
    ADD COLUMN `detailsTokenExpiresAt` DATETIME(3) NULL;

CREATE UNIQUE INDEX `signup_passwords_detailsTokenHash_key` ON `signup_passwords`(`detailsTokenHash`);
