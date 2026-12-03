# Session reminder recovery

Session reminders target the 24-hour point before an appointment. The backend scans on startup and then at `REMINDER_CHECK_INTERVAL_MS` (15 minutes by default, with a one-minute minimum). A scan recovers an eligible reminder only while the session is still upcoming and the reminder's 24-hour due time is within `REMINDER_RECOVERY_WINDOW_MS`.

The recovery window defaults to 24 hours and accepts values from one minute through seven days. Invalid values use the 24-hour default. Sessions that have started, or whose status is no longer `booked`, are not sent a reminder. The unique `reminder24h:<session-id>` notification event key is the final duplicate guard across repeated scans and backend instances.

Startup recovery is best-effort: a scan error is logged and does not stop the API. The periodic scan retries on the configured interval.
