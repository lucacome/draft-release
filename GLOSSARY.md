# Release notes and versioning

How draft-release names the next release, its version, and the notes generated for it.

## Language

**Branch run**:
A workflow run triggered on a branch, whose next release is a **Draft release** and whose **Version bump** is computed from the **Release notes**.
_Avoid_: branch flow

**Tag run**:
A workflow run triggered on a tag, where the tag fixes the release version and the **Version bump** is not used.
_Avoid_: tag flow

**Version bump**:
The major, minor, or patch increment chosen for the next release by checking whether the **Release notes** contain the headings for the major and minor **Categories**; matching is a substring check (`### <title>`) rather than an exact heading match, so a title like `Fix` matches `### Fixes` and can trigger a major bump. A major bump takes precedence over a minor one, and patch is the default.
_Avoid_: version increase

**Release notes**:
The Markdown content generated for the next release, organized into **Sections** by the release configuration and wrapped in optional header and footer templates.
_Avoid_: notes body, changelog

**Category**:
A release-configuration entry that maps a title to the pull-request labels whose entries appear under that title in the **Release notes**.
_Avoid_: section, group

**Section**:
One heading and its bullet entries in the **Release notes**, corresponding to a **Category**.
_Avoid_: group

**Draft release**:
A GitHub release marked as draft and not yet published to users.
_Avoid_: unpublished release

**Published release**:
A GitHub release that is no longer a **Draft release**.
_Avoid_: live release
