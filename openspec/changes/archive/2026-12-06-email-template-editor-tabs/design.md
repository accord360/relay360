# Design

## Context
The current editor combines form inputs, example values and a separate Preview draft action. The shared UI package provides buttons and fields but no tabs component. The no-key API and isolated iframe are already implemented.

## Goals / Non-Goals
Add a focused stateful tab workflow. No API, auth, tenant, delivery or identity changes.

## Decisions
Use shared Button components with standard tablist/tab/tabpanel relationships, roving tab focus and arrow/Home/End navigation. Keep form state in TemplateEditor across panel switches. Example values live in Preview and update it automatically; Refresh preview supports retry. Keep saved-template selection available in both views and open drafts in Build. Separate preview loading/errors from save/load status. An effect owns a cancellable request tied to the current tab, draft and values. Abort on cleanup and session cancellation, guard late completions, and associate displayed results with the exact input snapshot. Keep existing iframe sandbox and CSP.

## Risks / Trade-offs
Fast typing can create multiple requests → cancel prior requests and never display stale results. Session changes remount the editor as before → tenant data clearing stays intact. No change to served assets or service processes until the user rebuilds/restarts.
