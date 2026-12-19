import * as core from '@actions/core'
import * as semver from 'semver'
import type {Category} from './category.js'

export type SectionData = {
  [key: string]: string[]
}

const conventionalTypes = 'fix|feat|chore|docs|style|refactor|perf|test|build|ci|revert'
const conventionalPrefixRegex = new RegExp(`^\\* (${conventionalTypes})(\\([^)]+\\))?:\\s+`, 'i')

function findCategoryForHeading(trimmedLine: string, categories: Category[]): Category | undefined {
  const sectionMatch = trimmedLine.match(/^###\s(.+)$/)
  if (!sectionMatch) {
    return undefined
  }
  return categories.find((category) => category.title === sectionMatch[1])
}

/**
 * Rebuilds the markdown content with processed sections.
 *
 * This function takes the original release notes and replaces only the
 * categorized sections that we want to modify, leaving all other content untouched.
 *
 * @param originalBody - The original markdown content from GitHub
 * @param processedSections - The processed section data
 * @param categories - The category definitions
 * @returns Updated markdown with processed sections and all other content preserved
 */
export function rebuildMarkdown(originalBody: string, processedSections: SectionData, categories: Category[]): string {
  // Extract the structure of the original markdown
  const lines = originalBody.split('\n')
  const result: string[] = []

  // Track if we're inside a section that we need to replace
  let inReplaceableSection = false

  // Track the last section we processed to add newlines
  let lastSectionIndex = -1

  // Process each line
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmedLine = line.trim()

    // Detect any kind of section header (## or ###)
    if (trimmedLine.startsWith('##')) {
      // If we're starting a new section and have processed a section before,
      // add an extra newline between sections
      if (lastSectionIndex !== -1 && result.length > 0) {
        // Ensure there's a blank line after the last section
        if (result[result.length - 1] !== '') {
          result.push('')
        }
      }

      // Reset the section flag for any section header (including ## and ###)
      inReplaceableSection = false
      lastSectionIndex = result.length

      // Now check if this is specifically a category section header (### Title)
      const matchedCategory = findCategoryForHeading(trimmedLine, categories)

      if (matchedCategory) {
        // This is a section we want to replace
        inReplaceableSection = true
        const currentSectionLabel = matchedCategory.labels[0]

        // Add the section header
        result.push(line)

        // Add the processed items for this section
        const sectionItems = processedSections[currentSectionLabel] || []
        if (sectionItems.length > 0) {
          result.push(...sectionItems)
        }

        // Skip lines until we hit the next section or non-bullet item
        while (i + 1 < lines.length) {
          const nextLine = lines[i + 1]
          const nextTrimmed = nextLine.trim()

          if (nextTrimmed.startsWith('##')) {
            // This is the start of a new section
            break
          } else if (nextTrimmed && !nextTrimmed.startsWith('* ')) {
            // This is non-bulleted content - add it to result and stop replacing
            inReplaceableSection = false
            // Don't increment i so we'll process this line in the next loop iteration
            break
          }

          i++ // Skip this bullet point line
        }

        // Add a blank line after this section
        if (result[result.length - 1] !== '') {
          result.push('')
        }

        continue
      }

      // This is a section header, but not one we want to modify
      result.push(line)
    } else if (!inReplaceableSection) {
      // Not in a replaceable section, add the line as-is
      result.push(line)
    }
    // If we're in a replaceable section, skip this line (it's a bullet point we've already replaced)
  }

  // Ensure we don't have trailing blank lines at the end
  while (result.length > 0 && result[result.length - 1] === '') {
    result.pop()
  }

  return result.join('\n')
}

/**
 * Adds collapse tags to sections that exceed the specified item limit.
 *
 * @param sections - The processed section data
 * @param limit - Number of items after which to collapse a section
 * @returns SectionData with collapse tags added where needed
 */
export function collapseSections(sections: SectionData, limit: number): SectionData {
  if (limit <= 0) {
    return sections // No collapsing needed
  }

  const result: SectionData = {}

  // Process each section
  for (const [label, items] of Object.entries(sections)) {
    if (items.length <= limit) {
      // No need to collapse
      result[label] = [...items]
    } else {
      // If the section has more items than the limit, we'll collapse the entire section

      // Create a details/summary block with the total number of changes
      const beforeText = `<details><summary>${items.length} changes</summary>\n\n`
      const afterText = '\n</details>\n'

      // Rather than joining all items with the HTML tags, modify the first and last items directly
      const modifiedItems = [...items]

      // Add the opening HTML to the first item
      modifiedItems[0] = beforeText + modifiedItems[0]

      // Add the closing HTML to the last item
      modifiedItems[modifiedItems.length - 1] = modifiedItems[modifiedItems.length - 1] + afterText

      // Replace the section content with the modified version
      result[label] = modifiedItems
    }
  }

  return result
}

interface ParsedMarkdownSections {
  sections: SectionData
  categoriesWithEntries: Category[]
}

/**
 * Parses markdown release notes into label-keyed sections and the categories that have entries.
 *
 * @param markdown - The markdown content to parse
 * @param categories - Category definitions to match against section headings
 * @returns Label-keyed sections and categories with at least one bullet entry
 */
export function parseMarkdownSections(markdown: string, categories: Category[]): ParsedMarkdownSections {
  const lines = markdown.split('\n')
  const sections: SectionData = {}

  categories.forEach((category) => {
    category.labels.forEach((label) => {
      sections[label] = []
    })
  })

  const categoriesWithEntries = new Set<Category>()
  let currentLabel = ''
  let currentCategory: Category | undefined

  lines.forEach((line) => {
    const trimmedLine = line.trim()
    if (!trimmedLine) return // Ignore empty lines

    const matchedCategory = findCategoryForHeading(trimmedLine, categories)

    if (matchedCategory) {
      currentCategory = matchedCategory
      currentLabel = matchedCategory.labels[0]
    } else if (currentLabel !== '' && trimmedLine.startsWith('* ')) {
      sections[currentLabel].push(trimmedLine)
      if (currentCategory !== undefined) {
        categoriesWithEntries.add(currentCategory)
      }
    } else {
      currentCategory = undefined
      currentLabel = ''
    }
  })

  return {sections, categoriesWithEntries: categories.filter((category) => categoriesWithEntries.has(category))}
}

/**
 * Splits a markdown string into categorized sections using header and bullet list markers.
 *
 * The function parses the markdown content line by line to detect section headers marked with "### ".
 * When a header matches a category's title, it assigns subsequent bullet list items (lines starting with "* ")
 * to the corresponding section using the first label of the matching category. Empty lines are skipped, and
 * lines that do not match the expected patterns reset the current category.
 *
 * @param markdown - The markdown content to be parsed.
 * @param categories - An array of category definitions, each with a title and associated labels used for mapping sections.
 * @returns An object mapping category labels to arrays of markdown bullet list items.
 */
export function splitMarkdownSections(markdown: string, categories: Category[]): SectionData {
  return parseMarkdownSections(markdown, categories).sections
}

/**
 * Removes conventional commit prefixes from release note entries.
 *
 * @param sections - Parsed release note sections categorized by type
 * @returns Updated sections with prefixes removed
 */
export function removeConventionalPrefixes(sections: SectionData): SectionData {
  const result: SectionData = {}

  for (const [label, items] of Object.entries(sections)) {
    if (items.length === 0) {
      result[label] = []
      continue
    }

    const processedItems = items.map((item) => {
      if (conventionalPrefixRegex.test(item)) {
        // Replace the prefix with just "* " and capitalize first word
        let processed = item.replace(conventionalPrefixRegex, '* ')

        // Capitalize the first word after the bullet point
        processed = processed.replace(/^\* (.+)$/, (_, content) => {
          return `* ${capitalizeFirstWord(content)}`
        })

        return processed
      }
      return item
    })

    result[label] = processedItems
  }

  return result
}

/**
 * Extracts a conventional commit prefix from a string.
 *
 * @param str - The string containing a potential conventional commit prefix.
 * @returns The extracted prefix including scope and colon+space, or an empty string if none found.
 */
function getPrefix(str: string): string {
  const match = str.match(conventionalPrefixRegex)
  return match ? match[0].substring(2) : '' // Remove "* " prefix
}

interface UpdatePattern {
  name: string
  regex: RegExp
  isRenovate: boolean
  getGroupKey: (matches: RegExpMatchArray) => string
  getOriginalName: (matches: RegExpMatchArray) => string
  getLatestVersion: (matches: RegExpMatchArray) => string
  getInitialVersion: (matches: RegExpMatchArray) => string
  getBotName: (matches: RegExpMatchArray) => string
  getPRUrl: (matches: RegExpMatchArray) => string
  formatEntry: (name: string, latest: string, initial: string, prLinks: string, prefix?: string, botName?: string) => string
}

function formatUpdateEntry(
  text: string,
  prLinks: string,
  prefix: string | undefined,
  botName: string | undefined,
  defaultBot: string,
): string {
  return `* ${prefix || ''}${text} by @${botName || defaultBot} in ${prLinks}`
}

/**
 * Consolidates dependency update entries in release note sections.
 *
 * Processes parsed release note sections by grouping automated dependency update entries that match defined update patterns,
 * such as Renovate standard updates, Renovate lockfile maintenance, Dependabot updates, and pre-commit-ci updates.
 * For each dependency, it aggregates entries to record the most recent update while merging all relevant pull request links,
 * and preserves the original order of non-matching items.
 *
 * @param sections - Parsed release note sections categorized by type.
 * @returns Updated release note sections with consolidated dependency update entries.
 */
export function groupDependencyUpdates(sections: SectionData): SectionData {
  const result: SectionData = {}

  // Optional pattern part for conventional prefixes - can be used to enhance regexes
  const optionalPrefixPattern = `(?:(?:${conventionalTypes})(?:\\([^)]+\\))?:\\s+)?`

  // Create enhanced patterns that work with or without conventional prefixes
  const updatePatterns: UpdatePattern[] = [
    // Renovate standard dependency updates
    {
      name: 'renovate-dependency',
      isRenovate: true,
      // Match both "* Update..." and "* chore(deps): update..."
      regex: new RegExp(`\\* ${optionalPrefixPattern}Update (.*?) to (.*?) by @(renovate(?:\\[bot\\])?) in (.*)$`, 'i'),
      getGroupKey: (matches) => matches[1].trim().toLowerCase(),
      getOriginalName: (matches) => matches[1].trim(),
      getLatestVersion: (matches) => matches[2].trim(),
      getInitialVersion: () => '',
      getBotName: (matches) => matches[3].trim(),
      getPRUrl: (matches) => matches[4].trim(),
      formatEntry: (name, latest, _initial, prLinks, prefix, botName) =>
        formatUpdateEntry(`${prefix ? 'update' : 'Update'} ${name} to ${latest}`, prLinks, prefix, botName, 'renovate'),
    },
    // Renovate lock file maintenance
    {
      name: 'renovate-lockfile',
      isRenovate: true,
      // Match both "* Lock file..." and "* chore(deps): lock file..."
      regex: new RegExp(`\\* ${optionalPrefixPattern}Lock file maintenance by @(renovate(?:\\[bot\\])?) in (.*)$`, 'i'),
      getGroupKey: () => 'lock-file-maintenance',
      getOriginalName: () => 'Lock file maintenance',
      getLatestVersion: () => '',
      getInitialVersion: () => '',
      getBotName: (matches) => matches[1].trim(),
      getPRUrl: (matches) => matches[2].trim(),
      formatEntry: (_name, _latest, _initial, prLinks, prefix, botName) =>
        formatUpdateEntry(prefix ? 'lock file maintenance' : 'Lock file maintenance', prLinks, prefix, botName, 'renovate'),
    },
    // Dependabot updates
    {
      name: 'dependabot',
      isRenovate: false,
      // Match both "* Bump..." and "* chore(deps): bump..."
      regex: new RegExp(`\\* ${optionalPrefixPattern}Bump (.*?) from (.*?) to (.*?) by @(dependabot(?:\\[bot\\])?) in (.*)$`, 'i'),
      getGroupKey: (matches) => matches[1].trim().toLowerCase(),
      getOriginalName: (matches) => matches[1].trim(),
      getLatestVersion: (matches) => matches[3].trim(),
      getInitialVersion: (matches) => matches[2].trim(),
      getBotName: (matches) => matches[4].trim(),
      getPRUrl: (matches) => matches[5].trim(),
      formatEntry: (name, latest, initial, prLinks, prefix, botName) =>
        formatUpdateEntry(`${prefix ? 'bump' : 'Bump'} ${name} from ${initial} to ${latest}`, prLinks, prefix, botName, 'dependabot'),
    },
    // Pre-commit-ci updates
    {
      name: 'pre-commit-ci',
      isRenovate: false,
      regex: /\* \[pre-commit\.ci\] pre-commit autoupdate by @(pre-commit-ci(?:\[bot\])?) in (.*)$/,
      getGroupKey: () => 'pre-commit',
      getOriginalName: () => 'pre-commit',
      getLatestVersion: () => '',
      getInitialVersion: () => '',
      getBotName: (matches) => matches[1].trim(),
      getPRUrl: (matches) => matches[2].trim(),
      formatEntry: (_name, _latest, _initial, prLinks, _prefix, botName) =>
        `* [pre-commit.ci] pre-commit autoupdate by @${botName || 'pre-commit-ci'} in ${prLinks}`,
    },
  ]

  // Grouping structure — defined at function scope so it is not redeclared each loop iteration
  interface UpdateGroup {
    originalDependencyName: string
    latestVersion: string
    initialVersion: string
    allPRs: Set<string>
    pattern: UpdatePattern
    prefix: string
    botName: string
  }

  for (const [label, items] of Object.entries(sections)) {
    if (items.length === 0) {
      result[label] = []
      continue
    }

    const updateGroups = new Map<string, UpdateGroup>()
    const nonAutomatedItems = new Set<number>()

    // First pass: gather update information
    for (let i = 0; i < items.length; i++) {
      let matched = false

      // Try each pattern until one matches
      for (const pattern of updatePatterns) {
        const match = items[i].match(pattern.regex)
        if (match) {
          matched = true
          const groupKey = pattern.getGroupKey(match)
          const key = `${pattern.name}:${groupKey}`
          const prUrl = pattern.getPRUrl(match)

          // When creating the group, store the prefix and version
          const group = updateGroups.get(key)
          if (group === undefined) {
            updateGroups.set(key, {
              originalDependencyName: pattern.getOriginalName(match),
              latestVersion: pattern.getLatestVersion(match),
              initialVersion: pattern.getInitialVersion(match),
              allPRs: new Set([prUrl]),
              pattern,
              prefix: getPrefix(items[i]),
              botName: pattern.getBotName(match),
            })
          } else {
            group.allPRs.add(prUrl)

            // When we encounter a newer version, update the prefix along with the version
            const latestVersion = pattern.getLatestVersion(match)
            if (
              latestVersion &&
              group.latestVersion &&
              isNewerVersion(latestVersion, group.latestVersion, group.originalDependencyName, pattern.isRenovate)
            ) {
              // Update both version and prefix
              group.latestVersion = latestVersion
              group.prefix = getPrefix(items[i])
            }

            // Update initialVersion if needed (for Dependabot updates)
            const initialVersion = pattern.getInitialVersion(match)
            if (initialVersion) {
              if (!group.initialVersion || isEarlierVersion(initialVersion, group.initialVersion)) {
                group.initialVersion = initialVersion
              }
            }
          }
          break
        }
      }

      if (!matched) {
        // Not an automated update
        nonAutomatedItems.add(i)
      }
    }

    // Second pass: create the consolidated entries
    const processedGroups = new Set<string>()
    const newItems: string[] = []

    for (let i = 0; i < items.length; i++) {
      if (nonAutomatedItems.has(i)) {
        // Not an automated update - use directly
        newItems.push(items[i])
        continue
      }

      // For automated updates, directly find which pattern matches
      let groupKey: string | null = null

      // Find which pattern matches this item
      for (const pattern of updatePatterns) {
        const match = items[i].match(pattern.regex)
        if (match) {
          groupKey = `${pattern.name}:${pattern.getGroupKey(match)}`
          break
        }
      }

      if (groupKey && !processedGroups.has(groupKey)) {
        const group = updateGroups.get(groupKey)
        if (group !== undefined) {
          // Format the consolidated entry with properly sorted PR numbers
          const sortedPRs = Array.from(group.allPRs).sort((a, b) => {
            // Extract PR numbers from URLs
            const prNumA = parseInt(a.match(/\/pull\/(\d+)$/)?.[1] || '0')
            const prNumB = parseInt(b.match(/\/pull\/(\d+)$/)?.[1] || '0')

            // Compare numerically
            return prNumA - prNumB
          })

          const prLinks = sortedPRs.join(', ')
          const entry = group.pattern.formatEntry(
            group.originalDependencyName,
            group.latestVersion,
            group.initialVersion,
            prLinks,
            group.prefix,
            group.botName,
          )

          newItems.push(entry)
          processedGroups.add(groupKey)
        }
      }
      // Skip already processed groups
    }

    result[label] = newItems
  }

  return result
}

/**
 * Determines whether a candidate version should replace the current version.
 *
 * This function compares two version strings using several strategies to handle standard semver and
 * non-standard formats (via coercion). If either version string is missing or if an error occurs during
 * comparison, the function falls back to the automated update behavior indicated by the isRenovate flag.
 *
 * @param newVersion - The version string to evaluate as the new version.
 * @param currentVersion - The version string currently in use.
 * @param packageName - The name of the package being compared (used for debugging).
 * @param isRenovate - Indicates whether the update comes from Renovate, affecting fallback behavior.
 * @returns True if newVersion is determined to be newer than currentVersion; otherwise, false.
 */
function isNewerVersion(newVersion: string, currentVersion: string, packageName: string, isRenovate: boolean): boolean {
  if (!newVersion || !currentVersion) {
    return isRenovate // For empty versions in Renovate updates, trust the most recent
  }

  try {
    // Strategy 1: Direct semver comparison for valid versions
    if (semver.valid(newVersion) && semver.valid(currentVersion)) {
      const cleanNew = semver.clean(newVersion) || newVersion
      const cleanCurrent = semver.clean(currentVersion) || currentVersion

      core.debug(`[VERSION] Comparing semver versions for ${packageName}: ${cleanNew} vs ${cleanCurrent}`)

      if (semver.gt(cleanNew, cleanCurrent)) {
        core.debug(`[VERSION] ${newVersion} is newer than ${currentVersion}`)
        return true
      } else {
        core.debug(`[VERSION] ${currentVersion} is newer than or equal to ${newVersion}`)
        return false
      }
    }

    // Strategy 2: Try coercion for non-standard formats
    const coercedNew = semver.coerce(newVersion)
    const coercedCurrent = semver.coerce(currentVersion)

    if (coercedNew && coercedCurrent) {
      core.debug(`[VERSION] Comparing coerced versions: ${coercedNew.version} vs ${coercedCurrent.version}`)

      if (semver.gt(coercedNew, coercedCurrent)) {
        core.debug(`[VERSION] ${newVersion} is newer than ${currentVersion} (coerced)`)
        return true
      }
      return false
    }

    // Strategy 3: For other cases, trust Renovate's order
    if (isRenovate) {
      core.debug(`[RENOVATE] Fallback: Using most recent version ${newVersion}`)
      return true
    }

    return false
  } catch (err) {
    core.debug(`Version comparison error: ${err}`)
    // For errors with Renovate, trust the most recent PR
    return isRenovate
  }
}

const prereleasePattern = /^v?(\d+(?:\.\d+)*)(?:[-._]?(alpha|a|beta|b|rc|c|pre|preview|dev)[-._]?(\d*))?$/i
const prereleaseRanks: Record<string, number> = {
  dev: 0,
  alpha: 1,
  a: 1,
  beta: 2,
  b: 2,
  pre: 3,
  preview: 3,
  rc: 4,
  c: 4,
}
const finalReleaseRank = 5

interface NumericVersion {
  parts: number[]
  prereleaseRank: number
  prereleaseNumber: number
}

function parseNumericVersion(version: string): NumericVersion | undefined {
  const match = version.trim().match(prereleasePattern)
  if (!match) {
    return undefined
  }
  const suffix = match[2]?.toLowerCase()
  return {
    parts: match[1].split('.').map((part) => parseInt(part, 10)),
    prereleaseRank: suffix ? prereleaseRanks[suffix] : finalReleaseRank,
    prereleaseNumber: suffix && match[3] ? parseInt(match[3], 10) : 0,
  }
}

function isEarlierNumericVersion(initial: NumericVersion, current: NumericVersion): boolean {
  const length = Math.max(initial.parts.length, current.parts.length)
  for (let i = 0; i < length; i++) {
    const initPart = initial.parts[i] ?? 0
    const currentPart = current.parts[i] ?? 0
    if (initPart !== currentPart) {
      return initPart < currentPart
    }
  }
  if (initial.prereleaseRank !== current.prereleaseRank) {
    return initial.prereleaseRank < current.prereleaseRank
  }
  return initial.prereleaseNumber < current.prereleaseNumber
}

/**
 * Compares two version strings and determines if the initial version is earlier than the current one.
 * Used specifically for tracking the earliest "from" version in Dependabot updates.
 *
 * @param initialVersion - The new initial version to compare
 * @param currentInitialVersion - The current initial version to compare against
 * @returns True if the new initial version is earlier, false otherwise
 */
function isEarlierVersion(initialVersion: string, currentInitialVersion: string): boolean {
  if (!initialVersion || !currentInitialVersion) {
    return !!initialVersion
  }

  try {
    // Try standard semver comparison first
    if (semver.valid(initialVersion) && semver.valid(currentInitialVersion)) {
      return semver.lt(initialVersion, currentInitialVersion)
    }

    const parsedInitial = parseNumericVersion(initialVersion)
    const parsedCurrent = parseNumericVersion(currentInitialVersion)
    if (parsedInitial !== undefined && parsedCurrent !== undefined) {
      return isEarlierNumericVersion(parsedInitial, parsedCurrent)
    }

    // For other non-semver versions, compare the numeric sequence lexicographically
    const initNumbers = initialVersion.match(/\d+/g) || []
    const groupInitNumbers = currentInitialVersion.match(/\d+/g) || []

    if (initNumbers.length > 0 && groupInitNumbers.length > 0) {
      const length = Math.max(initNumbers.length, groupInitNumbers.length)
      for (let i = 0; i < length; i++) {
        const parsedInit = parseInt(initNumbers[i] ?? '0', 10)
        const parsedGroup = parseInt(groupInitNumbers[i] ?? '0', 10)
        if (parsedInit !== parsedGroup) {
          return parsedInit < parsedGroup
        }
      }
    }

    return false
  } catch (err) {
    core.debug(`Initial version comparison failed: ${err}. Keeping existing.`)
    return false
  }
}

// Helper function to capitalize the first word in a string
function capitalizeFirstWord(str: string): string {
  if (!str) return str
  const words = str.trim().split(/\s+/)
  if (words.length === 0) return str
  words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1)
  return words.join(' ')
}
