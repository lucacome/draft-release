import * as core from '@actions/core'
import * as github from '@actions/github'
import * as semver from 'semver'
import Handlebars from 'handlebars'
import {getContext} from './context.js'
import type {Inputs} from './context.js'
import {getCategories} from './category.js'
import type {Category} from './category.js'
import {collapseSections, groupDependencyUpdates, parseMarkdownSections, rebuildMarkdown, removeConventionalPrefixes} from './markdown.js'
import type {SectionData} from './markdown.js'

type VersionBump = 'major' | 'minor' | 'patch'

export interface ReleaseNotesRequest {
  tagName: string
  latestRelease: string
  targetCommitish: string
  isTag: boolean
}

export interface ReleaseNotes {
  body: string
  sections: SectionData
  header?: string
  footer?: string
  nextVersion: string
}

interface VariableObject {
  [key: string]: string
}

async function debugSections(groupName: string, sections: SectionData): Promise<void> {
  await core.group(groupName, async () => {
    core.debug(JSON.stringify(sections, null, 2))
  })
}

/**
 * Determines the version bump from the categories that have entries in the generated notes.
 *
 * A major category takes precedence over a minor one; when neither is present the bump is patch.
 *
 * @param categoriesWithEntries - Categories that have bullet entries in the generated notes
 * @param categories - Category definitions loaded from the release configuration
 * @param inputs - Action inputs providing the major and minor labels
 * @returns The version bump: `'major'`, `'minor'`, or `'patch'`
 */
function getVersionBump(categoriesWithEntries: Category[], categories: Category[], inputs: Inputs): VersionBump {
  const populatedCategories = new Set(categoriesWithEntries)
  const categoryForLabel = (label: string): Category | undefined => {
    if (label === '') {
      return undefined
    }
    return categories.find((category) => category.labels.includes(label))
  }

  const majorCategory = categoryForLabel(inputs.majorLabel)
  if (majorCategory !== undefined && populatedCategories.has(majorCategory)) {
    return 'major'
  }
  const minorCategory = categoryForLabel(inputs.minorLabel)
  if (minorCategory !== undefined && populatedCategories.has(minorCategory)) {
    return 'minor'
  }
  return 'patch'
}

// GitHub echoes tag_name in the Full Changelog URL (compare/<prev>...<tag> or commits/<tag>);
// rewrite the branch-run placeholder to the computed tag.
function replaceCompareTag(body: string, placeholderTag: string, nextVersion: string): string {
  const escapedTag = placeholderTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const fullChangelogPattern = new RegExp(
    `(\\*\\*Full Changelog\\*\\*: https?://\\S+/(?:compare/\\S*\\.\\.\\.|commits/))${escapedTag}(?=\\s|$|\\))`,
    'g',
  )
  return body.replace(fullChangelogPattern, (_match, prefix: string) => `${prefix}${nextVersion}`)
}

/**
 * Generates and formats release notes for a GitHub repository.
 *
 * Fetches release notes once from GitHub, splits them into categorized sections, optionally removes conventional
 * prefixes, groups dependency updates and collapses sections, then rebuilds the Markdown and applies header and
 * footer templates. The version bump is derived from the category headings that have entries in the generated
 * Markdown before template rendering; header and footer templates are rendered with the computed next version.
 *
 * @param client - Octokit client used to call GitHub
 * @param inputs - Parsed action inputs
 * @param request - Notes target: tag name, latest release, target commitish, and whether the tag fixes the version
 * @returns The rendered release notes, structured sections, rendered header/footer, and next version
 */
export async function generateReleaseNotes(
  client: ReturnType<typeof github.getOctokit>,
  inputs: Inputs,
  request: ReleaseNotesRequest,
): Promise<ReleaseNotes> {
  const context = await getContext(inputs.context)
  const previousTag = semver.valid(request.latestRelease) && semver.gt(request.latestRelease, '0.0.0') ? request.latestRelease : ''

  const notes = await client.rest.repos.generateReleaseNotes({
    ...context.repo,
    tag_name: request.tagName,
    previous_tag_name: previousTag,
    target_commitish: request.targetCommitish,
    configuration_file_path: inputs.configPath,
  })

  let body = notes.data.body

  // get all the variables from inputs.variables
  // Split only on the first '=' so values containing '=' (e.g. URLs) are preserved.
  const variables: VariableObject = inputs.variables.reduce((acc: VariableObject, variable: string) => {
    const eqIdx = variable.indexOf('=')
    if (eqIdx === -1) return acc
    acc[variable.slice(0, eqIdx)] = variable.slice(eqIdx + 1)
    return acc
  }, {})

  const categories = await getCategories(inputs)
  const parsed = parseMarkdownSections(body, categories)
  let sections = parsed.sections

  let nextVersion: string = request.tagName
  if (!request.isTag) {
    const versionBump = getVersionBump(parsed.categoriesWithEntries, categories, inputs)
    const incremented = semver.inc(request.latestRelease, versionBump)
    if (!incremented) {
      throw new Error(`Could not compute next version from latest release '${request.latestRelease}'. Ensure it is a valid semver tag.`)
    }
    nextVersion = `v${incremented}`
    body = replaceCompareTag(body, request.tagName, nextVersion)
  }

  if (inputs.removeConventionalPrefixes) {
    sections = removeConventionalPrefixes(sections)
    await debugSections('Removing conventional commit prefixes', sections)
  }

  if (inputs.groupDependencies) {
    sections = groupDependencyUpdates(sections)
    await debugSections('Grouping dependency updates', sections)
  }

  if (inputs.collapseAfter > 0) {
    sections = collapseSections(sections, inputs.collapseAfter)
    await debugSections('Collapsing sections', sections)
  }

  body = rebuildMarkdown(body, sections, categories)

  // variables to replace in header and footer
  const data = {
    version: nextVersion,
    'version-number': nextVersion.replace('v', ''),
    'previous-version': request.latestRelease,
    'previous-version-number': request.latestRelease.replace('v', ''),
    ...variables,
  }

  let header: string | undefined
  if (inputs.header) {
    const template = Handlebars.compile(inputs.header)
    header = template(data)
    body = `${header}\n\n${body}`
  }

  let footer: string | undefined
  if (inputs.footer) {
    const template = Handlebars.compile(inputs.footer)
    footer = template(data)
    body = `${body}\n\n${footer}`
  }

  return {body, sections, header, footer, nextVersion}
}
