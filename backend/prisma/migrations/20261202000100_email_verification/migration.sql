-- CreateTable
CREATE TABLE `email_verification_recipients` (
    `key` CHAR(64) NOT NULL,
    `windowEndsAt` DATETIME(3) NULL,
    `sendCount` INTEGER NOT NULL DEFAULT 0,
    `failureCount` INTEGER NOT NULL DEFAULT 0,
    `nextSendAt` DATETIME(3) NULL,
    `activeChallengeId` VARCHAR(36) NULL,
    `pendingChallengeId` VARCHAR(36) NULL,
    `pendingDeliveryId` VARCHAR(36) NULL,
    `pendingUntil` DATETIME(3) NULL,
    `updatedAt` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `email_verification_challenges` (
    `id` VARCHAR(36) NOT NULL,
    `recipientKey` CHAR(64) NOT NULL,
    `email` VARCHAR(254) NOT NULL,
    `codeHash` CHAR(64) NULL,
    `codeExpiresAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `attemptsLeft` INTEGER NOT NULL DEFAULT 5,
    `resendCount` INTEGER NOT NULL DEFAULT 0,
    `deliveryStatus` ENUM('SENDING', 'ACCEPTED', 'FAILED', 'UNCONFIRMED') NOT NULL,
    `verificationStatus` ENUM('PENDING', 'VERIFIED', 'SUPERSEDED', 'EXPIRED', 'LOCKED') NOT NULL DEFAULT 'PENDING',
    `deliveredAt` DATETIME(3) NULL,
    `verifiedAt` DATETIME(3) NULL,
    `registrationHash` CHAR(64) NULL,
    `registrationExpiresAt` DATETIME(3) NULL,
    `registrationConsumedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `email_verification_challenges_registrationHash_key`(`registrationHash`),
    INDEX `email_verification_challenges_recipientKey_idx`(`recipientKey`),
    INDEX `email_verification_challenges_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `signup_turnstile_redemptions` (
    `digest` CHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,

    INDEX `signup_turnstile_redemptions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`digest`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `email_verification_challenges` ADD CONSTRAINT `email_verification_challenges_recipientKey_fkey` FOREIGN KEY (`recipientKey`) REFERENCES `email_verification_recipients`(`key`) ON DELETE RESTRICT ON UPDATE CASCADE;
