import * as github from '@actions/github'
import * as core from '@actions/core'
import * as semver from 'semver'
import type {components as OctoOpenApiTypes} from '@octokit/openapi-types'
import {getContext} from './context.js'
import type {Inputs} from './context.js'
import type {ReleaseNotes} from './notes.js'

type Release = OctoOpenApiTypes['schemas']['release']

export type ReleaseData = {
  latestRelease: string
  releases: Release[]
  branch: string
  isTag: boolean
  nextRelease: string
}

export interface ReleaseReference {
  releaseId: string
  releaseUrl: string
}

type ReleaseSelection = Pick<ReleaseData, 'releases' | 'nextRelease' | 'isTag' | 'branch'>

export interface ReleaseTarget {
  releaseToUpdate: Release | undefined
  targetCommitish: string
}

/**
 * Selects the existing release that the current run should update, if any.
 *
 * Tag runs prefer a same-tag draft, then a same-tag published release. Branch runs match the target tag on the
 * branch first, then fall back to the most recent draft on that branch.
 *
 * @param selection - Release selection fields: sorted releases, next release, tag flag, and branch name
 * @returns The release to update, or `undefined` when a new release should be created
 */
export function selectReleaseToUpdate({releases, nextRelease, isTag, branch}: ReleaseSelection): Release | undefined {
  if (isTag) {
    const sameTagDraft = releases.find((release) => release.draft && release.tag_name === nextRelease)
    const sameTagPublished = releases.find((release) => !release.draft && release.tag_name === nextRelease)
    return sameTagDraft ?? sameTagPublished
  }

  return (
    releases.find((release) => release.draft && release.tag_name === nextRelease && release.target_commitish === branch) ??
    releases.find((release) => release.draft && release.target_commitish === branch)
  )
}

/**
 * Resolves the release to update and the target commitish for the current run.
 *
 * Tag runs use the matched release's target commitish (falling back to the current commit); branch runs target
 * the branch itself.
 *
 * @param selection - Release selection fields: sorted releases, next release, tag flag, and branch name
 * @param contextSha - Commit SHA used as the tag-run target when no release matches
 * @returns The release to update (if any) and the target commitish
 */
export function resolveReleaseTarget(selection: ReleaseSelection, contextSha: string): ReleaseTarget {
  const releaseToUpdate = selectReleaseToUpdate(selection)
  const targetCommitish = selection.isTag ? (releaseToUpdate?.target_commitish ?? contextSha) : selection.branch
  return {releaseToUpdate, targetCommitish}
}

/**
 * Fetches releases and determines the latest version and next release target for the current context.
 *
 * @param client - Octokit client used to list releases
 * @param inputs - Parsed action inputs
 * @returns Release metadata for the run: latest version, releases, branch/tag state, and next release
 */
export async function getRelease(client: ReturnType<typeof github.getOctokit>, inputs: Inputs): Promise<ReleaseData> {
  const releaseResponse: ReleaseData = {
    latestRelease: 'v0.0.0',
    releases: [],
    branch: '',
    isTag: false,
    nextRelease: '',
  }

  const context = await getContext(inputs.context)

  try {
    // get all releases
    const releases: Release[] = await client.paginate(client.rest.repos.listReleases, {
      ...context.repo,
      per_page: 100,
    })

    releases.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

    releaseResponse.releases = releases

    const isTag = context.ref.startsWith('refs/tags/')
    releaseResponse.branch = isTag ? 'tag' : context.ref.replace('refs/heads/', '')
    releaseResponse.isTag = isTag
    core.debug(`Current branch: ${releaseResponse.branch}`)
    releaseResponse.nextRelease = isTag ? context.ref.replace('refs/tags/', '') : ''

    if (releases.length === 0) {
      core.debug(`No releases found`)
      return releaseResponse
    }

    const releaseInCurrent = isTag
      ? undefined
      : releases.find((release) => !release.draft && release.target_commitish === releaseResponse.branch)

    if (releaseInCurrent === undefined) {
      core.debug(`No release found for branch ${releaseResponse.branch}`)

      const currentTag = releaseResponse.nextRelease
      const currentSemver = isTag ? semver.valid(currentTag) : null

      // For semver tag reruns, search the full list for a lower semver release before applying the date cutoff.
      let latestNonDraft =
        currentSemver !== null
          ? releases.find((release) => {
              if (release.draft || release.tag_name === currentTag) return false
              const tagSemver = semver.valid(release.tag_name)
              return tagSemver !== null && semver.lt(tagSemver, currentSemver)
            })
          : undefined

      if (latestNonDraft === undefined) {
        // Apply the date cutoff for non-semver tags, excluding the current tag and newer semver versions.
        const currentTagIndex = isTag ? releases.findIndex((release) => release.tag_name === currentTag) : -1
        const previousReleases = currentTagIndex === -1 ? releases : releases.slice(currentTagIndex + 1)
        latestNonDraft = previousReleases.find((release) => {
          if (release.draft || release.tag_name === currentTag) return false
          if (currentSemver === null) return true
          const tagSemver = semver.valid(release.tag_name)
          return tagSemver === null || semver.lt(tagSemver, currentSemver)
        })
      }

      if (latestNonDraft === undefined) {
        return releaseResponse
      }
      releaseResponse.latestRelease = latestNonDraft.tag_name
    } else {
      releaseResponse.latestRelease = releaseInCurrent.tag_name
    }
  } catch (error) {
    core.error(`Error getting releases: ${error}`)
    throw error
  }

  return releaseResponse
}

/**
 * Creates or updates the release for the computed next version using precomputed release notes.
 *
 * @param client - Octokit client used to create or update the release
 * @param inputs - Parsed action inputs, including publish and dry-run flags
 * @param releaseData - Release metadata including the computed next version
 * @param notes - Precomputed release notes to write to the release
 * @param releaseTarget - Resolved release to update (if any) and target commitish
 * @returns Release id and HTML URL (empty strings when dry-run skips the API calls)
 */
export async function createOrUpdateRelease(
  client: ReturnType<typeof github.getOctokit>,
  inputs: Inputs,
  releaseData: ReleaseData,
  notes: ReleaseNotes,
  releaseTarget: ReleaseTarget,
): Promise<ReleaseReference> {
  const context = await getContext(inputs.context)
  const nextRelease = releaseData.nextRelease
  const isTagRun = releaseData.isTag
  const {releaseToUpdate, targetCommitish} = releaseTarget

  const draft = isTagRun ? (releaseToUpdate?.draft === false ? false : !inputs.publish) : true
  core.debug(`targetCommitish: ${targetCommitish}`)

  let response
  if (!inputs.dryRun) {
    const releaseParams = {
      ...context.repo,
      tag_name: nextRelease,
      name: nextRelease,
      target_commitish: targetCommitish,
      body: notes.body,
      draft: draft,
    }

    response = await (releaseToUpdate === undefined
      ? client.rest.repos.createRelease({
          ...releaseParams,
        })
      : client.rest.repos.updateRelease({
          ...releaseParams,
          release_id: releaseToUpdate.id,
        }))
  }

  const separator = '----------------------------------'
  core.startGroup(`${releaseToUpdate === undefined ? 'Create' : 'Update'} release for ${nextRelease}`)
  core.info(separator)
  core.info(`latestRelease: ${releaseData.latestRelease}`)
  core.info(separator)
  core.info(`releaseNotes: ${notes.body}`)
  core.info(separator)
  core.info(`releaseURL: ${response?.data?.html_url}`)
  core.info(separator)
  core.debug(`releaseToUpdate: ${JSON.stringify(releaseToUpdate, null, 2)}`)
  core.debug(`${releaseToUpdate === undefined ? 'create' : 'update'}Release: ${JSON.stringify(response?.data, null, 2)}`)
  core.endGroup()

  return {
    releaseId: response?.data?.id !== undefined ? String(response.data.id) : '',
    releaseUrl: response?.data?.html_url?.trim() ?? '',
  }
}
