## Context
GitHub Packages currently offers 0.6.0. The shared product styles ship in the 0.7.0 release artifact.
## Goals / Non-Goals
Align both pages while retaining the existing read-only sample and authorization boundaries.
## Decisions
Pin the shared release archive with npm integrity and copy it into the build stage. Animate SVG elements with Motion and remove animation for reduced motion.
## Risks / Trade-offs
The archive requires manual upgrades until registry publication. Then use the published dependency and remove the Docker copy step.
