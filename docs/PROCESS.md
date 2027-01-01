# How it is built

The work follows [`SPEC.md`](../SPEC.md). Each part has requirements, a design and a task list in `.kiro/specs/`, and the code is written test first. [`PROGRESS.md`](../PROGRESS.md) records where the work stopped. In those files, `F-` IDs are functional scenarios and `T-` IDs are technical tests, listed in the tables of sections 3 and 4 of each part's `design.md` (for example `.kiro/specs/part-4-hardening/design.md`), and `B` IDs such as B13 are batches of tasks, listed in section 2.21 of that file.

## Parts

Parts 1 to 6 are built: the MVP, live updates, automation, UI polish, hardening, drafts with conflict resolution (Part 5, optional), and a second hardening round (Part 6). The reviews, coverage and audits for Parts 4 and 5 are done. All user checks are ticked. The requirements, design and tasks of Part 5 live in `.kiro/specs/part-5-branch-merge/`, and those of Part 6 in `.kiro/specs/part-6-hardening-2/`. Part 6 was one branch and one pull request.
