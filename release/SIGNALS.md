# AIHOT reset-credit forecasts

Version 0.4.0 reads the [AIHOT Codex calendar](https://aihot.news/codex-reset) through the [public JSON API](https://aihot.news/api/v1/codex-resets). The full calendar includes older credits whose published redemption deadline may still be ahead. A successful snapshot replaces previous events, including withdrawals and corrections. Only the parsed display fields and ETag are retained in memory.

The third ring selects the nearest open or upcoming reset_credit delivery window. Automatic resets, unclear forms, settled rounds and elapsed windows are excluded. The estimate field takes priority over the announced schedule. Both endpoints must have explicit offsets. A partial time leaves the countdown empty. Times are displayed in the viewer's zone, and both arcs are scaled to seven days. The independent natural reset uses the account service's actual window.

The nearest future presentation.redeemBefore is a public redemption cutoff. The account determines eligibility, receipt, use and individual expiry.

Anonymous HTTPS GETs use a fixed URL, conditional requests, a 12-second timeout, a 1 MiB decoded body cap and no redirects. The provider accepts no credentials or quota data. Successful reads are cached for 15 minutes. Failed reads retain stale data with a minimum one-minute retry delay and honor Retry-After on HTTP 429. Hidden panels, demo mode and disabled automatic refresh pause polling.

[AIHOT terms](https://aihot.news/terms) govern upstream data. Personal noncommercial and internal use are covered by the published terms. External commercial use requires prior written authorization. The project distributes its own code and synthetic fixtures under the repository license.

The legacy signals.local.json helper is used only by tests. Distribution packages exclude local readings.
