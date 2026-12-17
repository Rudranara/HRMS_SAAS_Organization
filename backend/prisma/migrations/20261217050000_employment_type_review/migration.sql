ALTER TABLE `organizations`
    ADD COLUMN `employmentTypes` JSON NULL,
    ADD COLUMN `employmentTypeReviewVersion` INTEGER NOT NULL DEFAULT -1;
