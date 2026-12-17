ALTER TABLE `organizations`
    ADD COLUMN `designations` JSON NULL,
    ADD COLUMN `designationReviewVersion` INTEGER NOT NULL DEFAULT -1;
