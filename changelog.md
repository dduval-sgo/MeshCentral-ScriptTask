# Changelog
All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Known Issues]
- None. Please feel free to submit an issue via [GitHub](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues) if you find anything.

## [0.2.0] - Unreleased
### Added
- Group schedules: schedule a script on a device group, a tag, or a tag within a group, instead of on chosen devices. The devices are looked up each time the schedule is due, so devices added later are included and ones that leave are not. Choose **Group or tag** on the Run page. ([#16](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/16))

Existing schedules are unchanged: they stay on the devices they were created for.

## [0.1.5] - 2026-12-22
### Fixed
- On some Node versions (24.16, 24.17, and 26.1 or later), clicking Install did nothing: the plugin stayed "Disabled", with no error. MeshCentral 1.3.2 and earlier can't unzip files larger than 64 KB compressed on those versions. ScriptTask's download no longer has any: `docs/` is left out, and the code editor is stored in three parts that the server joins. If an earlier install got stuck, just click Install again. ([#14](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/14) tracks removing the workaround)

## [0.1.4] - 2026-12-08
### Fixed
- Any text between two `#` on a line was replaced with `VAR_NOT_FOUND` on the device, comments included, so a Bash line like `# shellcheck disable=SC1091  # note` became the command `VAR_NOT_FOUND note`, and `${#a}${#b}` and PowerShell's `<# ... #>` were changed too. Only `#name#` with a variable-style name (letters, digits, `_ : . -`, the same rule the editor highlights by) becomes `VAR_NOT_FOUND` now. The server also no longer misses a real `#name#` that follows such text on the same line.

## [0.1.3] - 2026-10-26
### Added
- Built-in variables `#GBL:nodeName#`, `#GBL:meshName#`, `#GBL:tags#`, `#GBL:os#`, `#GBL:scriptName#` and `#GBL:runTime#`. Device details are read from MeshCentral when the run is sent, only for scripts that use them. ([#9](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/9))

### Fixed
- PowerShell scripts on Windows that asked for input (`Read-Host`, `pause`, a confirmation prompt) could hang like Batch scripts did (#6). PowerShell now runs non-interactively, so a prompt fails with an error instead of waiting.
- Variable values containing `$&`, `$1`, `$$` and similar were changed when inserted into a script, and a value containing `#text#` was turned into VAR_NOT_FOUND. Values are now inserted exactly as written.

## [0.1.2] - 2026-10-26
### Added
- Maximum run time: a setting (default 120 minutes; 0 for no limit) after which the device stops a script, and any programs it started, and records the run as an error with the output so far. Sent with each run, so it applies to runs sent after it changes. ([#5](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/5))

### Fixed
- Batch and Bash scripts that asked for input (`pause`, `set /p`, a Y/N prompt, `read`) could hang forever, because the prompt read the agent's own commands. Scripts now get no input (`NUL` on Windows, `/dev/null` elsewhere), so a prompt continues straight away. ([#6](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/6))
- If the MongoDB driver can't be found from the plugin's folder, ScriptTask now loads it the way MeshCentral did, and if that fails too it logs a clear message instead of failing with "Cannot find module 'mongodb'". The queue check no longer runs without a database. Tested with the official MeshCentral 1.3.1 Docker image on MongoDB 7, where the driver is found as is. ([#7](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/7))

## [0.1.1] - 2026-10-26
### Fixed
- Runs are sent to their device once. Before, a run that had been sent but hadn't reported back was sent again at every queue check and every reconnect, so a script that rebooted the device looped, and interrupted scripts ran twice. When a device's agent reconnects, ScriptTask now asks it which of its runs are still going; the others are recorded as **Interrupted** (an error, with Run again) and aren't rerun. If the result arrives later after all, it replaces "Interrupted". ([#2](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/2))
- Script and output files no longer pile up on devices or sit in folders other users can read. They're written to a `scripttask` folder next to the agent, open only to SYSTEM and Administrators on Windows (`chmod 700` elsewhere), which is emptied when the agent starts. Files left by earlier versions in the agent's folder or temp folders are removed. ([#3](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/3))
- The agent's list of running jobs could drop the wrong job, so a job could start twice or appear to run forever. ([#4](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/4))
- Two runs waiting for the same script on a device could get the first run's variable values.
- Lists were slow with a large history: the ScriptTask page read every job on every request to find which devices had jobs, and on MongoDB the indexes weren't created at all on a new database. With 100,000 runs, History's first page went from 1.8 s to 0.7 s on NeDB and from 0.8 s to 0.1 s on MongoDB; Overview from 2.1 s to 0.1 s (NeDB) and 0.9 s to 0.03 s (MongoDB); Queue, Batches and the queue check now take milliseconds. New indexes are added on MongoDB and NeDB, and startup no longer drops and rebuilds every MongoDB index when there aren't exactly six. ([#8](https://github.com/dduval-sgo/MeshCentral-ScriptTask/issues/8))
- A variable defined with the same name as a built-in (`GBL:nodeId`, `GBL:meshId`, `GBL:runBy`) was ignored: the built-in value always won. Built-ins are now the least specific level, so any variable with the same name replaces them, and the editor and Variables pages say so.
- Installing, reinstalling or upgrading the plugin without restarting MeshCentral could keep the previous version's code running, because MeshCentral's module cache isn't cleared. ScriptTask now compares its version with the one on disk and loads the new files itself.
- A copy of the plugin that has been replaced (by a reload, reinstall or upgrade), disabled or removed stops checking the queue, so two copies never send the same runs.

### Changed
- Scripts on Windows now start in the `scripttask` folder rather than the agent's folder. Scripts that save files using relative paths should use full paths.
- Readme: restart MeshCentral after installing, upgrading or removing the plugin.

### Added
- Tests for the agent-side module (`test/agent.test.js`).

## [0.1.0] - 2026-10-23
### Changed
- Redesigned for MeshCentral's Modern UI, with Bootstrap and Preact. Pages follow MeshCentral's theme and light/dark mode, including live switching. Classic UI is no longer supported.
- Device tab in a single column: run a script, the device's queue and schedules, its history, and for ScriptTask managers the variables that apply to it.
- The scheduler opens as a dialog instead of a popup window, and uses the browser's date and time inputs.
- Pages talk to the server through targeted request/reply messages. Changes are announced with small notices, sent only to users who can see the affected device, instead of broadcasting history, output and variable values.
- Requires MeshCentral 1.2.0 or later. Update URLs point to this fork.

### Added
- Plugin permissions: "Manage ScriptTask" (library, variables, multi-device runs; denied by default) and "Run scripts" (allowed by default). Running on a device also needs its Remote Commands right.
- Cancel individual pending runs. Users can cancel their own runs and delete their own schedules; managers can act on any.
- Output viewer with formatted JSON, line wrap, copy and download.
- Device tab: searchable script picker with per-user favourites. Scripts that can't run on the device's OS are listed but can't be chosen, with the reason shown.
- Run again from any history row.
- Long queues and schedule lists show the first 10 rows, with Show more.
- Per-schedule handling of offline devices: run when it reconnects (as before), run only if it reconnects within a set time, or skip. Runs that don't happen are recorded as Missed.
- Per-schedule handling of late runs (minutes, hourly and daily schedules): keep the original times, or shift to when the run actually happened.
- Edit and pause/resume schedules. Users can change schedules they created; managers can change any.
- Settings for managers: the Skip grace period (default 2 minutes, server-wide) and defaults for new schedules.
- Due runs start within seconds of a device connecting, instead of at the next minute's queue check.
- ScriptTask page for managers (My Server > Plugins > ScriptTask, or Open ScriptTask on a device tab): the script library with a folder tree, and for each script an editor plus its schedules, history and variables across all devices. Plugin settings moved here.
- Code editor (CodeMirror 6, bundled): line numbers, PowerShell, Bash and Batch highlighting, search and replace, Tab indenting, and #variables# highlighted, with their values on hover and unknown ones underlined. Line endings (CRLF or LF) are kept, or can be changed; Bash is always saved with LF.
- Code themes chosen per user, independent of the MeshCentral theme: Darcula, Dracula, Eclipse, GitHub Light/Dark, Monokai, Nord, One Dark, Solarized Light/Dark, Tokyo Night and VS Code Light/Dark. Auto picks GitHub Light or Darcula to match light or dark mode. Script output is shown in the same read-only code view.
- Queue, Schedules and History sections on the ScriptTask page, covering every device the manager can see. Filters for script, device group, device, status, source and who ran it (History also searches output and filters by date). Filters are kept in the page address. Lists are paged, and refresh by themselves when runs change.
- Bulk actions: cancel or run now for queued runs; pause, resume or delete schedules. A schedule's Run now runs the script once without changing the schedule.
- Runs sent to a device more than 30 minutes ago without a result are flagged "No result yet".
- Run section on the ScriptTask page: choose a script and devices (search, device group, tag, OS, online/offline, or selected only), then run now or schedule. Devices that can't run the script's type are listed but can't be selected. Selections can be saved as named device sets, per manager.
- Batches: a run or schedule on several devices is grouped as a batch, optionally named. The batch page shows progress, groups devices by identical output, lists each device's result, exports CSV, and runs again on the devices that failed, missed or didn't run. Scheduled batches are shown one run at a time.
- Queue, Schedules and History link each row to its batch, and can be filtered to one batch.
- Overview, the ScriptTask page's new landing section: counts of queued, waiting and running runs, errors, missed and completed runs in the last 24 hours, and active schedules, each opening the matching list. Needs attention lists runs with no result yet and recent errors and missed runs; Up next lists schedules' next runs; recent batches show their progress.
- Variables section: all variables in one table, with search, a scope filter, where each is used, and a warning for names scripts use that aren't defined. New variables can target any script, device group or device from a list.
- Secret variables: hidden in lists and in the editor until revealed. Scripts still receive the value.
- Settings for how long history is kept (default 90 days) and when a run is flagged "No result yet" (default 30 minutes).
- Settings for how often the queue checks for due runs (default 60 seconds), rows per page on the ScriptTask page, the start-time step for new schedules, and the indentation for scripts that don't have any yet.
- Keyboard shortcuts on the ScriptTask page (press ? to list them), and / to focus the script picker on the device tab.
- Readme rewritten, with screenshots.
- Server tests (`node --test test/*.test.js`).

### Fixed
- On MongoDB, runs and schedules now store their script and schedule as text ids, so filtering by script and looking up a schedule's runs work. Runs made by older versions are still found.
- A new schedule's default start time could be only seconds away, and already past when saved. It is now always at least a minute ahead.
- Schedules are calculated in the time zone they were created in, so "daily at 09:00" stays at 09:00 across daylight-saving changes.
- A device that was offline no longer gets a burst of catch-up runs for a weekly schedule, and a schedule's end time is honoured.
- Script names, variable values and script output are no longer inserted into the page as HTML.
- Renaming or moving a folder no longer flattens its subfolders. Deleting a folder removes everything below it, with their schedules.
- Agents can only report results for their own jobs.
- Managers only see variables for device groups and devices they can see in MeshCentral.
- Deleting a script also deletes its script variables.
- Jobs whose script was deleted are closed instead of retried every minute.
- Editing a Bash script no longer fails on line-ending normalisation.
- NeDB queries no longer inherit a previous query's sort and limit (a list could silently stop at 200 items).

### Removed
- tail.DateTime dependency.
- Library editing on the device tab (it is on the ScriptTask page now). Managers keep the variables that apply to the device, and "Run on several devices…" opens the Run section with the device chosen.

## [0.0.20] - 2025-01-08
### Fixed
- Merge PR fixing MeshCentral 1.1.35+ compatibility

## [0.0.19] - 2024-02-07
### Fixed
- Merge PR fixing scroll bars and Powershell execution policy

## [0.0.18] - 2022-03-12
### Fixed
- Compatibility with MeshCentral => 0.9.98 (promise requirement removed from MeshCentral, nedb moved to @yetzt/nedb)

## [0.0.17] - 2021-10-07
### Fixed
- Compatibility with MeshCentral > 0.9.7

## [0.0.16] - 2021-05-18
### Fixed
- Drag/drop scripts between folders

## [0.0.15] - 2020-03-07
### Fixed
- Prevent race condition with conflicting plugins changing the app views directory by using absolute paths

## [0.0.14] - 2020-02-28
### Added
- Add new script from ScriptTask plugin without dragging/uploading an existing script
- Variables introduced. Supports global, script, mesh, and node level. Overridden in that order.

## [0.0.13] - 2020-02-15
### Fixed
- Folder rename function now working as intended
- Removed ability to "edit" folders as if they were a script

## [0.0.12] - 2020-02-14
### Fixed
- Rename function broke when filetype tags were added

## [0.0.11] - 2020-01-24
### Added
- Advanced selection of nodes based on mesh and tag membership

## [0.0.10] - 2020-01-02
### Fixed
- Removed logging to MeshCentral events DB for each script run / refresh event (causing events file to grow quickly and crash NeDB instances)

## [0.0.9] - 2019-12-24
### Fixed
- Native Powershell scripts now run correctly on more versions of Linux/MacOS

## [0.0.8] - 2019-12-23
### Fixed
- Force strip carriage returns from bash scripts

## [0.0.7] - 2019-12-23
### Fixed
- Some versions of Linux don't default the agents root to the MeshAgent's directory. Added path detection for a safe temp zone. Thanks /u/Reverent for the assist in debugging that one!

## [0.0.6] - 2019-12-23
### Added
- Status return of a script as success/failure if the script does not produce output
- Endpoint debugging toggle via console (plugin scripttask debug)
### Fixed
- Made some endpoint calls a little safer with try/catch to stop errors from killing the process

## [0.0.5] - 2019-12-22
### Added
- NeDB support
### Fixed
- CSS call looking for mapping file removed
- Date/time select on schedule screen might not have had the correct mimetype, thus not appeared in some instances

## [0.0.4] - 2019-12-22
### Added
- Script type identifier to the script tree view
### Fixed
- Prevent catch-up jobs from running every minute on long running schedules when a node is offline for a period of time.
- Check for scheduled jobs 1 minute in the future to prevent schedules running 1 minute behind intended time.

## [0.0.3] - 2019-12-20
### Fixed
- Typo causing installs to think Mongo is not in use

## [0.0.2] - 2019-12-20
### Added
- Suppressed errors and made a nice error message for those without MongoDB (currently unsupported)

## [0.0.1] - 2019-12-20
### Added
- Released initial version
