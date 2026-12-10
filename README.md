# Architecture Studio

## v1.1.3

Set the project's display title with top-level `name`. Modules sharing a `group` string appear in one named region. Set optional per-file progress using a module's `fileStatus`, e.g. `{"src/worker.c":"in-progress"}`. Supported values are `planned`, `in-progress`, `blocked` and `completed`. The presence symbol is checked independently against disk.

For file relationships that static analysis cannot resolve, add top-level `fileDependencies`, e.g. `[{"from":"src/worker.c","to":"include/queue.h"}]`. Both paths must be declared. Select a file and choose incoming or outgoing links to isolate its immediate neighbors.

## v1.1.2

Hover over a group to see its module descriptions, or hover over a file to see its responsibility. When preparing the diagram, Codex fills missing notes from the source and preserves existing annotations. Edit a module's `description` or its path-keyed `fileNotes` in `architecture.json` to customize the text.

## v1.1.1

Install this repository in your Codex skills directory under the folder name `arch-studio`. For a fresh installation on Windows with Git and access to this repository, run:

```powershell
git clone https://github.com/asahi1005/codex-architecture-studio.git "$env:USERPROFILE/.codex/skills/arch-studio"
```

Open a new Codex chat in the project you want to explore and enter `$arch-studio` to open its interactive diagram in the right panel.

## v1.1

The Codex panel draws declared module dependencies between group borders and detected local `require` or `#include` references between files. Expand the source inventory warning to see source files missing from the architecture model.

Architecture Studio is a local-first VS Code extension for architecture-first development. A checked-in `architecture.json` is the source of truth for modules, dependencies, source files, and progress. The activity-bar view turns that model into an interactive architecture map.

## MVP capabilities

- Renders architecture modules and direct dependencies in a VS Code sidebar webview.
- Colors modules as `planned`, `in-progress`, `completed`, or `blocked`.
- Opens the first existing real source file when a module is clicked.
- Watches workspace files and refreshes derived progress after create/change/delete events.
- Keeps manual status available for modules whose readiness cannot be inferred from files.
- Previews Git changes for the whole project, completed modules, or selected modules.
- Shows repository root, branch, origin URL, pending upstream commits, selected files, diff, and module dependencies.
- Blocks commits when its heuristic secret scan finds a sensitive filename or common credential pattern.
- Requires a native modal confirmation before commit and a separate confirmation before push.

The extension never pushes automatically. It does not create remotes, change branches, force-push, rewrite history, or overwrite an existing `architecture.json`.

## Requirements

- VS Code 1.92 or newer
- Node.js 20 or newer for tests
- Git on `PATH` for Git preview/commit/push
- An existing Git remote and authentication if push is eventually confirmed

No runtime npm dependencies are used.

## Run from source

1. Open this `architecture-studio` folder in VS Code.
2. Press `F5` and choose **Extension Development Host** if prompted.
3. In the new VS Code window, open the project you want to map.
4. Open the Architecture Studio icon in the activity bar.
5. Select **Create starter architecture**, or copy `examples/architecture.json` to the project root as `architecture.json` and edit its paths.

To create an installable VSIX, run:

```powershell
npx @vscode/vsce package
code --install-extension .\architecture-studio-1.1.3.vsix
```

Packaging downloads `@vscode/vsce`; it is intentionally not a project dependency. Running from source and tests do not require installation.

## architecture.json

```json
{
  "$schema": "./architecture.schema.json",
  "version": 1,
  "name": "Shop",
  "modules": [
    {
      "id": "catalog",
      "name": "Catalog",
      "description": "Product queries",
      "files": ["src/catalog.js", "test/catalog.test.js"],
      "dependsOn": [],
      "status": "planned",
      "statusMode": "auto"
    }
  ]
}
```

With automatic status enabled:

- none of a module's files exist: `planned`
- only some files exist: `in-progress`
- all files exist: `completed`
- `status: "blocked"`: stays blocked
- `statusMode: "manual"`: preserves the explicit status

While the extension is active in a trusted workspace, refresh and file events persist changed automatic statuses to the model. Writeback waits while the model has unsaved editor changes. With automatic status disabled the model stays user-managed.

The `architectureStudio.architectureFile` setting can point to a different workspace-relative model. The model and all declared module files must remain inside the open workspace.

## Safe GitHub workflow

Module colors show development progress. **Check synchronization** queries Git separately and displays a timestamped branch snapshot, the count of changed files and the remote comparison. A successful commit or push refreshes this snapshot. A synchronized branch may still have uncommitted files. Cancelling the commit dialog stops the operation. Cancelling the subsequent push keeps the approved local commit available for later publication.

1. Choose **All project changes**, **Completed modules**, or **Selected modules**.
2. Enter a commit message and click **Preview changes**.
3. Review repository, branch, remote, pending commits, selected files, sensitive findings, dependencies, and diff.
4. Choose **Confirm commit** or **Confirm commit, then ask to push**.
5. Confirm the native commit dialog. If push was requested, review and confirm the separate push dialog.

The preview lists direct dependencies for the selected modules and marks dependencies outside the selection. Both preview and push review query the same-named branch at the origin push URL. An unavailable remote is identified in the preview. A sensitive finding suppresses the displayed diff. The filename and reason remain visible.

To publish previous local commits later, choose **Review and push existing commits**. A new remote branch includes the full reachable commit history.

“All” means every changed file reported by Git inside the project. The module scopes include only changed files declared by the matching modules. Existing staged content outside the chosen paths is not included in a module-scoped path-limited commit. Any file, scope, branch, remote, diff, or commit-message change invalidates the preview and requires a fresh preview before commit.

## Tests

```powershell
npm test
```

The tests use Node's built-in test runner and cover schema validation, automatic status, scope selection, path containment, secret scanning, and Git command behavior.

## MVP limitations

- The graph uses a simple vertical layout; large architectures need zoom, grouping, and a stronger layout engine.
- A module opens its first existing file; file choice within a module is not yet shown in the graph.
- Completion is based on file existence, not test results or semantic completeness.
- Secret detection is heuristic and cannot guarantee that a commit is safe.
- GitHub interaction uses the local Git CLI and configured `origin`; there is no GitHub OAuth, repository creation, branch picker, pull request creation, or remote file browser.
- New text files up to 512 KiB show their contents. Larger files and binary files show a content hash.
- The first workspace folder is used in multi-root workspaces.
