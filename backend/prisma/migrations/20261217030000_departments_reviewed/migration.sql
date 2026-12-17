ALTER TABLE `organizations` ADD COLUMN `departmentsReviewed` BOOLEAN NOT NULL DEFAULT false;
UPDATE `organizations`
SET `departmentsReviewed` = true
WHERE `departmentReviewVersion` > 0
  AND JSON_CONTAINS(`departments`, '{"suggested":false}');
