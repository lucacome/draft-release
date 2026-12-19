import {randomUUID} from 'crypto'
import * as github from '@actions/github'
import * as core from '@actions/core'
import {getRelease, createOrUpdateRelease, resolveReleaseTarget} from './release.js'
import type {ReleaseTarget} from './release.js'
import {generateReleaseNotes} from './notes.js'
import type {ReleaseNotes} from './notes.js'
import {getContext, getInputs} from './context.js'
import type {Inputs} from './context.js'

async function getBranchHeadSha(
  client: ReturnType<typeof github.getOctokit>,
  repo: typeof github.context.repo,
  branch: string,
): Promise<string> {
  const ref = await client.rest.git.getRef({...repo, ref: `heads/${branch}`})
  return ref.data.object.sha
}

/**
 * Runs the draft-release action: resolves inputs and context, generates release notes (regenerating against the
 * computed tag when it already exists on branch runs), computes the next version for branch runs, publishes the
 * release, and sets action outputs.
 *
 * @returns Resolves when the action completes; failures are reported through `core.setFailed`
 */
export async function run(): Promise<void> {
  try {
    const inputs: Inputs = getInputs()
    const client = github.getOctokit(inputs.githubToken)
    const context = await getContext(inputs.context)

    await core.group(`Context info`, async () => {
      core.info(`eventName: ${context.eventName}`)
      core.info(`sha: ${context.sha}`)
      core.info(`ref: ${context.ref}`)
      core.info(`workflow: ${context.workflow}`)
      core.info(`action: ${context.action}`)
      core.info(`actor: ${context.actor}`)
      core.info(`owner: ${context.repo.owner}`)
      core.info(`repo: ${context.repo.repo}`)
      core.info(`job: ${context.job}`)
      core.info(`runNumber: ${context.runNumber}`)
      core.info(`runAttempt: ${context.runAttempt}`)
      core.info(`runId: ${context.runId}`)
    })

    const releaseData = await getRelease(client, inputs)
    core.setOutput('previous-version', releaseData.latestRelease)

    await core.group(`Releases`, async () => {
      core.info(`Latest release: ${releaseData.latestRelease}`)
      core.info(`Found ${releaseData.releases.length} release(s):`)
      core.info(`-`.repeat(20))
      releaseData.releases.forEach((release) => {
        core.info(`ID: ${release.id}`)
        core.info(`Release: ${release.tag_name}`)
        core.info(`Draft: ${release.draft}`)
        core.info(`Target commitish: ${release.target_commitish}`)
        core.info(`-`.repeat(20))
      })
    })

    let notes: ReleaseNotes
    let target: ReleaseTarget
    let notesAreForExistingTag = false
    if (!releaseData.isTag) {
      const resolveTargetAndCheckTag = async (): Promise<{target: ReleaseTarget; hasExactTag: boolean}> => {
        const resolvedTarget = resolveReleaseTarget(releaseData, context.sha)
        let existingTagRefs = await client.rest.git.listMatchingRefs({
          ...context.repo,
          ref: `tags/${releaseData.nextRelease}`,
        })
        const hasExactTag = (): boolean => existingTagRefs.data.some((ref) => ref.ref === `refs/tags/${releaseData.nextRelease}`)
        if (!inputs.dryRun && resolvedTarget.releaseToUpdate?.tag_name !== releaseData.nextRelease) {
          const publishedRelease = releaseData.releases.find((release) => !release.draft && release.tag_name === releaseData.nextRelease)
          if (publishedRelease !== undefined) {
            throw new Error(
              `Release for tag '${releaseData.nextRelease}' already exists and is published; refusing to create a duplicate draft.`,
            )
          }
        }
        if (!hasExactTag()) {
          // Revalidate before accepting the placeholder notes body; this narrows, but cannot close, the tag-creation race.
          existingTagRefs = await client.rest.git.listMatchingRefs({
            ...context.repo,
            ref: `tags/${releaseData.nextRelease}`,
          })
        }
        return {target: resolvedTarget, hasExactTag: hasExactTag()}
      }

      // Branch run: the notes determine the version bump before the next tag exists.
      // Use a fresh placeholder tag so an existing tag named "next" can never become the target.
      const initialBranchSha = await getBranchHeadSha(client, context.repo, releaseData.branch)
      notes = await generateReleaseNotes(client, inputs, {
        tagName: `next-placeholder-${randomUUID()}`,
        latestRelease: releaseData.latestRelease,
        targetCommitish: releaseData.branch,
        isTag: false,
      })
      releaseData.nextRelease = notes.nextVersion
      const initialResolution = await resolveTargetAndCheckTag()
      target = initialResolution.target
      let hasExactTag = initialResolution.hasExactTag

      if (!hasExactTag && (await getBranchHeadSha(client, context.repo, releaseData.branch)) !== initialBranchSha) {
        const previousNextRelease = releaseData.nextRelease
        // The branch advanced since the probe: refresh notes against the current branch so the bump is recomputed.
        notes = await generateReleaseNotes(client, inputs, {
          tagName: `next-placeholder-${randomUUID()}`,
          latestRelease: releaseData.latestRelease,
          targetCommitish: releaseData.branch,
          isTag: false,
        })
        releaseData.nextRelease = notes.nextVersion
        if (releaseData.nextRelease !== previousNextRelease) {
          // The version changed: repeat target selection, tag, and published-release checks for the new version.
          const refreshedResolution = await resolveTargetAndCheckTag()
          target = refreshedResolution.target
          hasExactTag = refreshedResolution.hasExactTag
        }
      }

      if (hasExactTag) {
        // The computed tag already exists: regenerate notes against that tag so later changes are excluded.
        notes = await generateReleaseNotes(client, inputs, {
          tagName: releaseData.nextRelease,
          latestRelease: releaseData.latestRelease,
          targetCommitish: releaseData.branch,
          isTag: true,
        })
        releaseData.nextRelease = notes.nextVersion
        notesAreForExistingTag = true
      }
    } else {
      target = resolveReleaseTarget(releaseData, context.sha)
      notes = await generateReleaseNotes(client, inputs, {
        tagName: releaseData.nextRelease,
        latestRelease: releaseData.latestRelease,
        targetCommitish: target.targetCommitish,
        isTag: releaseData.isTag,
      })
      releaseData.nextRelease = notes.nextVersion
    }
    const setNotesOutputs = (): void => {
      core.setOutput('version', notes.nextVersion)
      core.setOutput('release-notes', notes.body.trim())
      core.setOutput('release-sections', JSON.stringify(notes.sections))
      if (notes.header !== undefined) {
        core.setOutput('release-header', notes.header.trim())
      }
      if (notes.footer !== undefined) {
        core.setOutput('release-footer', notes.footer.trim())
      }
    }
    setNotesOutputs()

    const {releaseId, releaseUrl} = await createOrUpdateRelease(client, inputs, releaseData, notes, target)
    core.setOutput('release-id', releaseId)
    core.setOutput('release-url', releaseUrl)
    if (!releaseData.isTag && !inputs.dryRun && !notesAreForExistingTag) {
      // A tag created during publication can invalidate the placeholder branch notes; reconcile after writing.
      const publishedTagRefs = await client.rest.git.listMatchingRefs({
        ...context.repo,
        ref: `tags/${releaseData.nextRelease}`,
      })
      if (publishedTagRefs.data.some((ref) => ref.ref === `refs/tags/${releaseData.nextRelease}`)) {
        const tagNotes = await generateReleaseNotes(client, inputs, {
          tagName: releaseData.nextRelease,
          latestRelease: releaseData.latestRelease,
          targetCommitish: releaseData.branch,
          isTag: true,
        })
        let canUpdateRelease = false
        if (releaseId !== '') {
          const currentRelease = await client.rest.repos.getRelease({
            ...context.repo,
            release_id: Number(releaseId),
          })
          canUpdateRelease =
            currentRelease.data.draft === true &&
            currentRelease.data.tag_name === releaseData.nextRelease &&
            currentRelease.data.body === notes.body
          if (canUpdateRelease) {
            await client.rest.repos.updateRelease({
              ...context.repo,
              release_id: Number(releaseId),
              body: tagNotes.body,
            })
          }
        }
        if (canUpdateRelease) {
          notes = tagNotes
          releaseData.nextRelease = notes.nextVersion
          setNotesOutputs()
        }
      }
    }
  } catch (error) {
    if (error instanceof Error) core.setFailed(error.message)
  }
}
