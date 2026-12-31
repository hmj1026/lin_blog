-- 依預設類型的代稱帶入欄位組；其他類型維持 NONE，由站長在後台選擇。只寫入新欄位
UPDATE "InquiryType" SET "fieldGroup" = 'PROJECT' WHERE "slug" = 'project' AND "fieldGroup" = 'NONE';
UPDATE "InquiryType" SET "fieldGroup" = 'LECTURE' WHERE "slug" = 'lecture' AND "fieldGroup" = 'NONE';
UPDATE "InquiryType" SET "fieldGroup" = 'EXPERIENCE' WHERE "slug" = 'experience' AND "fieldGroup" = 'NONE';
