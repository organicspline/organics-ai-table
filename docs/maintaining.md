# Maintaining

For the person who runs this repository. Users do not need this page.

## Settings on GitHub

These are not in the code. Somebody has to switch them on once.

| Setting | Where | Why |
|---|---|---|
| Require approval for all external contributors | Actions, General | By default only first-time contributors need it |
| Require actions to be pinned to a full-length commit SHA | Actions, General | A changed tag of an action cannot bring in other code |
| Read-only workflow permissions | Actions, General | Workflows that need more say so themselves |
| Enable release immutability | General, Releases | Locks tag and files after publishing. Counts only for later releases, so switch it on before the first one. |
| Rule for tags `v*`: restrict updates, restrict deletions, block force pushes | Rules, Rulesets | Nobody moves a tag to another commit |
| Rule for `main`: restrict deletions, block force pushes, require the check "test" | Rules, Rulesets | Nothing gets in with red tests. GitHub then refuses a direct push of an untested commit, so changes go through a pull request. |
| Push protection for secrets | security settings | Stops a key before it is public |
| Private vulnerability reporting | security settings | [SECURITY.md](../SECURITY.md) sends people there. Possible only in a public repository. |
| CodeQL "Default setup" stays off | security settings | `codeql.yml` already does it, and GitHub rejects its results while the default setup is on |

With GitHub Free, rulesets work only in a public repository.

**Review every change to `.github` and `tools` line by line.** A pull request can change the checks that it has to pass.

## What runs when

| | While private | Public |
|---|---|---|
| Test | only by hand, because Mac runners cost money | every push to `main`, every pull request, once when it becomes public, and before each release |
| Firmware | by hand or with a tag, only builds | with a tag also a draft release |
| CodeQL | only asks whether the repository is public | push, pull request, every Monday, and once when it becomes public |

GitHub switches off the Monday run after 60 days without activity in the repository. Dependabot updates only the actions. Update these by hand: ESP-IDF in `firmware.yml`, gitleaks and cJSON in `test.yml`.

## A release

1. Set the version in `package.json` and the date in `CHANGELOG.md`. Merge that to `main` and wait until Test is green.
2. **Tag only while the repository is public.** A tag from the private time never gets a release.

   ```sh
   git tag v0.1.0
   git push origin v0.1.0
   ```

3. The workflow Firmware runs all tests, builds and creates a draft. It stops if the tag does not fit the version, if the tag was moved, or if there already is a draft.
4. Check the draft. Download all files into one folder:

   ```sh
   gh attestation verify organics-ai-table.bin --repo organicspline/organics-ai-table --source-ref refs/tags/v0.1.0
   shasum -a 256 -c SHA256SUMS
   ```

   Then try exactly this file on a display: `node bridge/table.mjs flash --image <file>`
5. Publish the draft. Before that nobody else can load the files.
6. Put the release into `firmware/release.json`: `version` without the "v", `url` of `organics-ai-table.bin` in the release, `sha256` from `SHA256SUMS`. `protocol` has to match `PROTOCOL` in `bridge/lock.mjs`.
7. Add the same address to [network.md](network.md), a test asks for it. For the first release also change every place that this finds, and remove the marks:

   ```sh
   grep -rn '<!-- release -->' --include='*.md' .
   ```

8. Merge that to `main`. Until then `table.mjs flash` without a file still says that there is no release, or loads the one before.

If something is wrong with a draft, delete the draft. If it is already published, leave it and make a new version.
