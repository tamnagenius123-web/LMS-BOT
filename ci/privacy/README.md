# Private data checks

The `policy` action checks the commits proposed to main, PR titles and PR bodies. It runs Gitleaks 8.30.1 with a verified archive checksum, read-only permissions and rules from the base commit. A second check verifies the merged range on main. The `branch privacy` workflow scans pushed feature commits against main's rules on branches containing the workflow. Checks print a category and exit status. They do not publish matched text, paths, reports or artifacts.

Provider credentials, LMS session tokens, literal student numbers, common personal email addresses, private work-session links and roster headers are covered. Private filenames and export directories are checked even when their files are binary. Environment templates are allowed and their contents are scanned. Git ranges include intermediate commits, commit messages and author/committer email text. Use a GitHub noreply address for commits. GitHub's account email preferences also affect server-created merge records.

## Before uploading

Install Python 3 and the [Gitleaks CLI](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1). From the repository root activate the pre-push hook for this clone:

```sh
git config --local core.hooksPath .githooks
```

If this clone already uses a hooks manager, invoke `.githooks/pre-push` with the original arguments and stdin from the existing pre-push hook instead. On a new branch fetch `origin/main` before the first push. The hook requires an available scanner and stops on incomplete inspection. To check the committed branch manually:

```sh
python -B ci/privacy/scan.py "$(git rev-parse origin/main)" "$(git rev-parse HEAD)"
```

For tests use `python -B -m unittest discover -s ci/privacy`. A nonstandard Gitleaks installation can set `GITLEAKS_BIN` to an executable path.

## Repository settings

Actions run after GitHub receives data. For server-side prevention of supported secrets, a repository administrator can enable [push protection](https://docs.github.com/en/code-security/concepts/secret-security/push-protection) and require the policy check through a main branch ruleset. Run the local hook before uploading private LMS material. Screenshots, encrypted archives, arbitrary documents and free-form student text need human review. These checks do not scan issue comments or third-party Actions logs. If credentials have already been published, revoke them at the issuing provider and coordinate repository cleanup privately.
