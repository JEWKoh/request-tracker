# Requirements: Part 4a UI Polish

## Introduction

Part 4a makes the demo read well at any width, tell a first-time visitor what to do, and stop bad input before it is sent. It covers batches B11a and B11b and tasks 4a.1-4a.8 of `SPEC.md`. It is polish. It adds no features, and it changes `web` only.

B11a (branch `b11a-form-validation`) covers the forms: validation, the assignee select and the create success message. B11b (branch `b11b-layout-states`) covers the header, the responsive layout, the list states and the visual system. The build order is B11, B11a, B11b, B12, B13.

This document is based on `SPEC.md` as changed by pull request #30 (header rule, tasks 4a.2, 4a.3, 4a.5 and 4a.6, the assignee select, validation and visual rules). `SPEC.md` is the master spec. If this document and `SPEC.md` disagree, `SPEC.md` wins and the conflict must be raised before building.

Each requirement lists its source: the `SPEC.md` tasks and sections it comes from. "User decision" marks a point the user decided and that is now in `SPEC.md`. Where `SPEC.md` leaves a detail open, `design.md` records the choice made.

Not covered: any change to `history`, `realtime` or `workflow`, their contracts, or the task numbers in Parts 1 to 5. The status bar (task 4.6), the accessibility checks (task 4.12) and the Playwright tests belong to Part 4. A separate mobile layout and dark mode are out of scope.

## Glossary

- **web:** the Next.js (App Router) app on port 3000.
- **history:** the Node, TypeScript and Express service on port 3001. Source of truth for requests and their events.
- **Create form:** the form in `web` that creates a request. It has the title and the priority only.
- **Edit form:** the form in `web` that edits the selected request.
- **Detail area:** the right-hand column (or the section after the list on a narrow screen) with the selected request's edit form, history and Undo.
- **Detail heading:** the heading of the detail area.
- **Header region:** the region at the top of the page. It already holds the page title, the "Viewing as" select, the demo banner and the live-update announcements.
- **Viewing as select:** the existing Alice or Bob select. It sets who is acting, not who is assigned.
- **Assignee options:** one constant, used only by the edit form, in the `requests` feature, in this order: Unassigned (value `null`), Alice, Bob, Carol, Dan, Erin, `on-call`.
- **Trimmed length:** the JavaScript `length` of the title after trimming.
- **Out-of-list assignee:** a request's current assignee that is not in the assignee options.
- **Narrow screen:** a screen below 768 px wide, which has the one-column layout.
- **Custom properties:** CSS custom properties, defined once, for colours, spacing and type sizes.
- **User check:** an item in the completion list of `SPEC.md` that only the user ticks.

## Requirements

### Requirement 1: Title validation function

**User story:** As a user, I want a bad title caught before it is sent, so that I get a clear message instead of a server error.

Source: task 4a.1; section 5 (Data, `title`), section 6, section 4a (Validation, Rules for this part); user decision (how characters are counted).

#### Acceptance criteria

1. THE `web` app SHALL have one pure function, `validateRequestFields(values)`, that returns the error messages by field.
2. IF a validator already exists in the create form, THEN THE function SHALL reuse it.
3. THE function SHALL trim the title first, then check it.
4. WHEN the trimmed title is empty, including a title of only spaces, THE function SHALL return `Enter a title.` for the title.
5. WHEN the trimmed title is longer than 200 characters, THE function SHALL return `Title must be 200 characters or fewer. You have N.` for the title, where N is the trimmed length.
6. A title of 200 characters after trimming SHALL be valid, and a title of 201 characters SHALL be invalid.
7. Characters SHALL be counted as the JavaScript `length` of the trimmed text. *(User decision.)*
8. THE title limit in section 5 (1 to 200 characters after trimming) SHALL be the only source of the rule. THE app SHALL add no second schema or second copy of the rule.
9. THE client check SHALL be a convenience. `history` SHALL still validate everything, and a rejection from the server SHALL show the existing generic error message.
10. THE function SHALL have unit tests for both messages, trimming, the boundaries at 200 and 201, whitespace-only titles, and the value of N.

### Requirement 2: Assignee options

**User story:** As a user, I want to choose an assignee from a list when I edit a request, so that I cannot type an invalid one.

Source: task 4a.1; section 4a (Fields); section 5 (Browser edits); user decision (the select is in the edit form only).

#### Acceptance criteria

1. THE `requests` feature SHALL have one constant for the assignee options, in this order: Unassigned (value `null`), Alice, Bob, Carol, Dan, Erin, `on-call`.
2. THE constant SHALL list at most five names, not counting Unassigned and `on-call`.
3. ONLY the edit form SHALL use this constant. THE create form SHALL have no assignee control. *(User decision.)*
4. THE constant SHALL have a test for its order, its length (at most 5 names), and that `on-call` and Unassigned (`null`) are present.
5. THE server SHALL stay unchanged. `history` SHALL still accept any assignee of 1 to 50 characters after trimming. THE select is a convenience and not a security control.
6. THE Viewing as select SHALL stay separate from the assignee select.

### Requirement 3: Create form fields

**User story:** As a user, I want a create form that shows me what to enter and catches mistakes, so that I can create a request first time.

Source: task 4a.2; section 4a (Fields, Placeholder and label rules, Validation); section 5 (defaults); section 11; user decision (no assignee in the create form).

#### Acceptance criteria

1. THE create form SHALL have a title text input labelled "Title (required)", with a placeholder that is an example, such as `Replace the broken office monitor`.
2. THE create form SHALL have a Priority select labelled "Priority" with the options `low`, `normal` and `high`, and the default Normal.
3. THE create form SHALL have no assignee select. A new request SHALL start Unassigned (`assignee` is `null`). *(User decision.)*
4. EVERY control SHALL keep a visible label. A placeholder SHALL never replace a label and SHALL never hold information the user needs once they start typing.
5. "Required" SHALL be written in the label text, and SHALL not rely on colour or an asterisk alone.
6. THE placeholder colour SHALL be set explicitly and SHALL meet 4.5:1 contrast.
7. THE helper text "Up to 200 characters." SHALL show under the title and SHALL be linked to the input with `aria-describedby`.
8. THE title input SHALL have no `maxLength`.
9. WHILE the title is longer than 160 characters, THE form SHALL show a plain-text character count such as `12/200` under the title, using the trimmed length. The count SHALL not be a live region.
10. WHEN the title is invalid at submit, THE form SHALL send no request.
11. THE form SHALL not change what it sends to `history`, and SHALL not change any client or query key. It SHALL send `title`, `priority` and `actor` only (section 5).

### Requirement 4: Validation error behaviour

**User story:** As a user, I want an error to appear when it helps and not while I am still typing, so that the form does not nag me.

Source: tasks 4a.2 and 4a.3; section 4a (Validation); section 11; F-4a.10.

#### Acceptance criteria

1. THE title error SHALL show after the title has lost focus once and the user has typed in it, or after a submit attempt. Nothing SHALL show while the user is still typing in an untouched field, and a field that lost focus without being typed in SHALL show nothing. After a successful create, the form SHALL return to that untouched state.
2. WHILE an error shows, THE error SHALL update as the user types and SHALL clear as soon as the title is valid.
3. WHEN a submit has an error, THE form SHALL send no request, show the error, and move focus to the title.
4. THE error SHALL be text beside the field, linked to the input with `aria-describedby`, and THE input SHALL have `aria-invalid="true"`. THE error SHALL not rely on colour or an icon alone.
5. THE edit form SHALL use the same validation function, the same messages and the same error behaviour as the create form.

### Requirement 5: Edit form

**User story:** As a user, I want the edit form to validate like the create form and let me change the assignee from a list, so that editing is consistent.

Source: task 4a.3; section 4a (Fields, Validation); section 6 (Rules); user decision (the out-of-list rule stays in the edit form).

#### Acceptance criteria

1. THE edit form SHALL use `validateRequestFields` and the assignee select with the assignee options. It SHALL be the only form with an assignee select. *(User decision.)*
2. IF the request's current assignee is an out-of-list assignee, THEN THE edit form SHALL add it as one more option, selected.
3. Opening a request and saving it SHALL never change its assignee by accident.
4. THE edit form SHALL keep Save disabled when nothing changed.
5. THE edit form SHALL keep optimistic edits with rollback when `history` rejects the change.
6. THE edit form SHALL keep following the server's values after an undo.
7. THE tests SHALL cover the out-of-list assignee, Save disabled, rollback and the post-undo values.

### Requirement 6: After a successful create

**User story:** As a user, I want the form ready for the next request after I create one, so that I can keep going and know it worked.

Source: task 4a.4; section 4a (Validation, last two bullets); section 6 (create waits for the response); user decision (how long the message stays).

#### Acceptance criteria

1. WHEN `history` accepts a create, THE form SHALL clear its fields and reset its errors.
2. WHEN `history` accepts a create, THE focus SHALL return to the title input.
3. WHEN `history` accepts a create, THE app SHALL announce "Request created." as a polite status message.
4. Create SHALL wait for the response from `history`, as before. THE form SHALL not clear before the response.
5. THE "Request created." message SHALL stay until the user types in the title again or submits again. *(User decision.)*

### Requirement 7: Header region

**User story:** As a user, I want the header to stay as it is, so that the page title, the Viewing as select, the demo banner and the live-update announcements remain where they were.

Source: task 4a.5; section 4a (intro, Layout and states, Header); task 4.6; user decision (status bar goes into the existing header in B12).

#### Acceptance criteria

1. THE header region SHALL stay at the top of the page with everything already in it: the page title, the Viewing as select, the demo banner and the live-update announcements.
2. THE header region SHALL be unchanged by this part.
3. THE app SHALL not add an empty element for the status bar. Task 4.6 adds the bar to this region later, in B12, to the existing page header. *(User decision.)*

### Requirement 8: One responsive layout

**User story:** As a user on any device, I want the page to fit my screen, so that I never scroll sideways.

Source: task 4a.5; section 4a (Rules for this part, Width); section 11; user decision (one layout at the 768 px breakpoint).

#### Acceptance criteria

1. THE layout SHALL change only through CSS. THE app SHALL have no separate mobile layout and no device detection.
2. THE page SHALL have one layout with one breakpoint, 768 px. *(User decision.)*
3. BELOW 768 px, THE page SHALL show one column: form, list, then detail.
4. AT 768 px and wider, THE page SHALL show two columns: the form and the list on the left, and the selected request's edit form, history and Undo on the right.
5. THE existing 800 px (50rem) breakpoint in `globals.css` SHALL become 768 px. *(User decision.)*
6. AT 320 px wide, THE page SHALL have no horizontal scrolling.
7. THE text SHALL be able to be enlarged to 200% without loss.
8. THE app SHALL NOT disable pinch zoom, and THE page SHALL have a viewport meta tag.
9. THE layout itself SHALL be checked by the user (F-4a.9), because jsdom cannot check it.

### Requirement 9: Selecting a request

**User story:** As a user, I want to see which request is selected and be taken to its details, so that I do not have to scroll to find them.

Source: tasks 4a.5; section 4a (Layout and states: Selected row, narrow-screen focus); section 11.

#### Acceptance criteria

1. WHEN a request is selected on a narrow screen, THE app SHALL move focus to the detail heading and scroll it into view.
2. THE selected row SHALL be marked with more than colour: a visible outline or marker, and `aria-current="true"`.

### Requirement 10: Hint, empty list, loading and list error

**User story:** As a first-time visitor, I want clear messages when nothing is selected, the list is empty, the list is loading or loading failed, so that I know what to do next.

Source: task 4a.6; section 4a (Layout and states).

#### Acceptance criteria

1. WHEN no request is selected, THE detail area SHALL say `Select a request to edit it and see its history.`
2. WHEN the list has no requests, THE list SHALL say `No requests yet. Create the first one above.`
3. THE empty-list message SHALL change from `No requests yet.` to the text in criterion 2.
4. THE existing test that expects the old text SHALL be updated in the same commit, with no other assertion changed.
5. WHILE the list is loading, THE list SHALL show `Loading requests…` in a `role="status"` region.
6. IF the list fails to load, THEN THE app SHALL show the existing generic error with a Retry button that refetches the list.
7. IF the app already has the list error and the Retry button, THEN THE change SHALL add only what is missing.
8. THE component tests SHALL query by role or label where possible.

### Requirement 11: Visual system and controls

**User story:** As a user, I want a clear, consistent look with controls that are easy to hit and see, so that the app is easy to read and use.

Source: task 4a.7; section 4a (Rules for this part, Layout and states); section 11; task 1.16 and F-1.20; user decision (type size, line height, spacing, where values are defined, border contrast and text input height).

#### Acceptance criteria

1. THE app SHALL define the type scale, the spacing scale and the badge styles once, as custom properties.
2. THE app SHALL use plain CSS with custom properties for colours, spacing and type sizes, in one place.
3. Priority badges and status badges SHALL always contain text.
4. Primary, secondary and disabled buttons SHALL look different from each other.
5. Buttons, selects and list rows SHALL be at least 44 px high. Text inputs SHALL also be at least 44 px high. *(User decision.)*
6. THE visible focus style SHALL stay on every control. Task 1.16 and F-1.20 SHALL still pass.
7. THE app SHALL add no animation. IF a transition is added later, THEN it SHALL respect `prefers-reduced-motion`.
8. Input text SHALL be at least 16 px, and line height SHALL be at least 1.4. *(User decision.)*
9. Spacing SHALL move in 4 px steps. *(User decision.)*
10. `design.md` SHALL define the type scale and the badge values once, and THE app SHALL define them once as custom properties. *(User decision.)*
11. THE borders of inputs and buttons SHALL have at least 3:1 contrast against the page background. *(User decision.)*
12. THE tests SHALL check what jsdom can check, such as the placeholder colour being set, the focus style being present and badges containing text.

### Requirement 12: README

**User story:** As a reader of the README, I want the new behaviour listed, so that I know what the app does.

Source: task 4a.8; section 4a (Honesty); section 11.

#### Acceptance criteria

1. THE README features list SHALL get one new line, and nothing else SHALL change in the README.
2. THE README SHALL not claim WCAG compliance.
3. Task 4a.8 has no test. It SHALL be verified by opening the README.

### Requirement 13: Scope limits

**User story:** As the project owner, I want this part kept small, so that polish does not turn into new features.

Source: section 4a (Rules for this part, Why not Formik and Yup); section 1 (Spec changes); section 14; user decision (existing tests).

#### Acceptance criteria

1. THE part SHALL change `web` only. It SHALL not change `history`, `realtime` or `workflow`, their contracts, or the task numbers in Parts 1 to 5.
2. THE part SHALL add no new packages. It SHALL use no form library and no UI kit. Formik and Yup SHALL not be added without asking the user first.
3. THE forms SHALL use plain React state.
4. THE part SHALL reuse the existing components, hooks and tests. A file SHALL be moved or renamed only when a task needs it.
5. THE part SHALL not change what the forms send, what the clients return, or any query key.
6. THE part SHALL add no features.
7. IF required behaviour is missing from `SPEC.md`, or `SPEC.md` contradicts itself, THEN THE agent SHALL stop and propose a spec change, and SHALL edit `SPEC.md` only after the user approves.
8. WHEN a `SPEC.md` change makes an existing test fail on an exact string or label, THE agent SHALL update only that expected string or label, in the commit that causes the change. No assertion SHALL be weakened or deleted. THE pull request description SHALL list the number of assertions touched. *(User decision.)*

### Requirement 14: Part 4a completion

**User story:** As the project owner, I want clear done criteria, so that I know when the polish is finished.

Source: section 4a (Part 4a is done when); section 8; section 13; section 4a (Build plan, last paragraph).

#### Acceptance criteria

1. WHEN Part 4a is complete, all tests SHALL pass.
2. WHEN Part 4a is complete, coverage in `web` SHALL be at or above 70%. Coverage is a target and not a gate. IF it is below target, THEN the important untested behaviour SHALL be listed and the user asked before more tests are written.
3. F-4a.9 SHALL be a user check: at 320, 768 and 1280 px wide there is no horizontal scrolling and the layout matches the rules above.
4. F-4a.10 SHALL be a user check: submitting an empty title shows the message and moves focus to the title.
5. THE agent SHALL never tick F-4a.9 or F-4a.10.
6. `design.md` for this part SHALL follow section 12, with IDs F-4a.n and T-4a.n. Test names SHALL start with the ID of the test spec they implement.
7. THE accessibility checks in task 4.12 SHALL run later, on this UI.
