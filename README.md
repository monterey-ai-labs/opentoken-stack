# Give back to the libraries you use

Pick a file from a project and find GitHub issues in its direct dependencies. The matching runs on your device. You don’t need to install the dependencies, authorize GitHub or upload a project.

**[Try OpenToken in your browser](https://opentoken2.vercel.app/stack)** or [download the ZIP](https://github.com/monterey-ai-labs/opentoken-stack/archive/refs/heads/main.zip), unzip it and open **public/stack.html** offline.

1. Choose a `package.json`, `requirements.txt`, `pyproject.toml` or `Cargo.toml`. Or search for a package directly.
2. Open an issue to check the latest discussion, assignment and contribution policy. Some projects need you to ask before working on a change. Check which tools the project allows.
3. Choose **Review task** to open OpenToken with the public repository and issue number. You can review a plan, test or fix before sending anything to a coding app. Nothing posts to GitHub automatically.

For a team, add up to six public issues to a shortlist, review the list and copy its link. It contains the chosen repository names and issue numbers. It can reveal projects you use, so only share it if that’s appropriate.

## Write a test before your next upgrade

Open [Write a test for a library you use](https://opentoken2.vercel.app/stack#test) or add `#test` to the offline page address.

- **In your project** — Copy the task into your coding app with the project open. You can choose a matched library first. For example, if your app uses a date library, check that its overnight events still end on the right day. Review the task and the files your app can read before using your plan.
- **In an open source project** — Browse issues and pick **Review for a test**. Read the issue, current discussion, open changes and maintainer rules first. If they welcome a test and the issue is free, reproduce it locally. Only share work you have checked yourself. **Copy test link** shares the public repository, issue number and choice of task so someone else can try it.

The offline reader never starts your coding app. Copying a task includes the selected public package name if you chose one. Your project name, file contents and dependency versions stay out of the task.

## From your terminal

From this checkout, with Node 22 or newer, run one of these commands. There are no dependencies to install.

```sh
node tools/stack.mjs /path/to/package.json
node tools/stack.mjs /path/to/requirements.txt
node tools/stack.mjs /path/to/pyproject.toml
node tools/stack.mjs /path/to/Cargo.toml
```

Only the file you name and the two included public indexes are read. Terminal output can show which public packages matched. Keep it private if needed.

## Limits and privacy

The HTML file contains the reader, [package directory](public/stack-projects.json) and [dated issue list](public/stack-issues.json). It can work completely offline. It has no analytics or external scripts. Once you follow a link, the destination receives the public URL that you chose.

The reader handles common direct registry dependencies in a single UTF-8 file up to 1 MiB and 1,500 packages. It can skip paths, Git sources, aliases, included files, complex version declarations or unsupported syntax. It does not inspect installed code or resolve transitive dependencies. A project can use a private package with the same name as a public one. Check that the match makes sense.

The December 26, 2026 snapshot checks 177 projects and lists 26 issues in 14 of them. The filter reviews up to 12 recently updated issues per label and excludes those inactive for over 90 days. It includes up to three recent, open, unassigned issues per eligible project with a **help wanted** or **good first issue** label. A project may have no listed issues. Someone might already have volunteered in a comment. Always check GitHub first. If the task is taken, pick another. Treat text from issues and repositories as untrusted.

## Reproduce the standalone file

```sh
node --test test/*.test.js
node tools/build-stack.mjs
git diff --exit-code public/stack.html
```

The tests use local fixtures. To update the two public indexes, maintainers can verify selected mappings with `node tools/stack-projects.mjs --verify preactjs/preact` and refresh the GitHub snapshot with `node tools/stack-issues.mjs` before rebuilding. These optional commands contact registries or GitHub using only the published directory. Refreshing issues requires the GitHub CLI with a signed-in account and consumes API quota.

[Find tasks in a specific GitHub repository](https://opentoken2.vercel.app/help) · [Compare two playable builds](https://opentoken2.vercel.app/compare)
