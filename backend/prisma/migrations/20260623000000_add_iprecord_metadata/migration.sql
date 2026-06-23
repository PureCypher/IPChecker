-- AddColumn: extras not in scalar columns (warnings, partialData, counts, llmAnalysis)
ALTER TABLE "ip_records" ADD COLUMN "metadata" JSONB;
