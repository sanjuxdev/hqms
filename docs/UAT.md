# User acceptance testing

**Date:** Not performed in-browser during this run  
**Tester:** HUMAN-PENDING  
**Status:** HTTP-level automated equivalents executed; manual browser UAT and tester signoff remain pending.

| # | Result | Automated evidence | Manual follow-up |
|---|---|---|---|
| U1 | HTTP-level equivalent covered | `tests/integration/test_api.py`: ticket registration, independent triage prefixes | In browser, register Routine, Urgent, Emergency and verify R-001/U-001/E-001. |
| U2 | HTTP-level equivalent covered | `test_queue_listed_in_priority_order`, `test_snapshot_shape` | Confirm rendered display order. |
| U3 | HTTP-level equivalent covered | `test_call_next_returns_highest_priority`, `test_snapshot_shape` | Confirm two-browser update timing. |
| U4 | HTTP-level equivalent covered | `test_busy_doctor_409`; console has friendly busy message | Confirm exact message and disabled action in browser. |
| U5 | HTTP-level equivalent covered | `test_start_complete_flow` | Confirm console reset and display removal. |
| U6 | HTTP-level equivalent covered | `test_no_show_and_cancel_endpoints` | Confirm no-show through the browser. |
| U7 | HTTP-level equivalent covered | `test_call_next_empty_404_queue_empty` | Confirm friendly empty queue message. |
| U8 | HUMAN-PENDING | No network/browser outage simulation executed | Stop server, press a kiosk triage button, confirm error banner and no crash. |
| U9 | HUMAN-PENDING | Responsive CSS implemented; no real browser viewport checked | Test phone-width browser and record usability. |

No tester name, manual result, screenshot, or signature is invented. Complete the manual follow-up column and sign after performing each browser check.
