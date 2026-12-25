-- Turns on the daily deletion of guests unused for 12 months (#267, functions in `unused_guests`).
-- Approved by the owner on 2026-12-25 after a dry run: 0 of 23 guests due, none before 2027-11-18.
--
-- 03:41 UTC: off the hour and apart from cron-history-cleanup (03:17). cron.schedule() with an
-- existing job name updates that job, so re-running this keeps one job.
-- To stop it: select cron.unschedule('unused-guests');

select cron.schedule('unused-guests', '41 3 * * *', $$select private.delete_unused_guests()$$);
