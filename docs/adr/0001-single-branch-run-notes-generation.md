# Branch-run release-notes generation

A branch run needs the generated release notes to compute the **Version bump** before the next release version exists,
so the action generates notes with a unique placeholder tag (`next-placeholder-<uuid>`) and reuses that body for the
release when the computed tag is new. `tag_name` also appears in the generated `**Full Changelog**` URL
(`compare/<previous>...<tag>` or `commits/<tag>`), so the action rewrites that URL's placeholder tag to the computed
version before using the body. If the computed tag already exists, the action requests notes again against that tag so
the draft excludes later changes; if that tag already has a published release without a same-tag draft, non-dry runs fail
before publishing rather than creating a duplicate.
