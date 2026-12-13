## Why
The public home and authenticated console must share a single origin, application and release.
## What Changes
Retire the standalone artifact and serve both routes through the regular web image. Validate explicit production settings before listening.
## Capabilities
### Modified Capabilities
- public-landing
## Impact
Web routes, CI packaging and deployment documentation. No cluster or identity mutations.
