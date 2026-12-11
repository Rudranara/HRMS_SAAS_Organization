CREATE TABLE `passkey_credentials` (
    `credentialId` VARBINARY(1023) NOT NULL,
    `accountEmail` VARCHAR(254) NOT NULL,
    `userHandle` BINARY(32) NOT NULL,
    `publicKey` BLOB NOT NULL,
    `counter` INT UNSIGNED NOT NULL,
    `transports` JSON NULL,
    `deviceType` ENUM('SINGLE_DEVICE', 'MULTI_DEVICE') NOT NULL,
    `backedUp` BOOLEAN NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastUsedAt` DATETIME(3) NULL,
    PRIMARY KEY (`credentialId`),
    KEY `passkey_credentials_accountEmail_idx` (`accountEmail`),
    CONSTRAINT `passkey_credentials_accountEmail_fkey`
      FOREIGN KEY (`accountEmail`) REFERENCES `signup_passwords` (`email`)
      ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB ROW_FORMAT=DYNAMIC
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
