CREATE TABLE `signup_totp_enrollments` (
    `id` VARCHAR(36) NOT NULL,
    `accountEmail` VARCHAR(254) NOT NULL,
    `secretEnvelope` VARBINARY(128) NOT NULL,
    `encryptionKeyId` VARCHAR(64) NOT NULL,
    `confirmedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastAcceptedStep` BIGINT NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `signup_totp_enrollments_accountEmail_key` (`accountEmail`),
    CONSTRAINT `signup_totp_enrollments_accountEmail_fkey`
        FOREIGN KEY (`accountEmail`) REFERENCES `signup_passwords` (`email`)
        ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
