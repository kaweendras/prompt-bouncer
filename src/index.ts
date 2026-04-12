// Export main classes and functions
export { AIContentFilter } from "./filter";
export {
  DETECTION_CATEGORIES,
  getAllKeywords,
  getKeywordsByCategory,
  getCategoryNames,
} from "./wordLists";
export type {
  FilterConfig,
  ModerationResult,
  DetectionCategory,
} from "./types";

// Convenience functions for quick use
import { AIContentFilter } from "./filter";
import type { FilterConfig, ModerationResult } from "./types";

/**
 * Create a filter instance with default settings
 */
export const createFilter = (config?: FilterConfig): AIContentFilter => {
  return new AIContentFilter(config);
};

// Lazily-initialized singleton used by the stateless convenience functions
// below. Avoids rebuilding the full banned-word sets on every call when no
// custom config is provided.
let _defaultFilter: AIContentFilter | null = null;
function getDefaultFilter(): AIContentFilter {
  if (!_defaultFilter) {
    _defaultFilter = new AIContentFilter();
  }
  return _defaultFilter;
}

/**
 * Quick moderation function with default settings
 */
export const moderate = (
  text: string,
  config?: FilterConfig
): ModerationResult => {
  if (config) {
    return new AIContentFilter(config).moderate(text);
  }
  return getDefaultFilter().moderate(text);
};

/**
 * Quick safety check with default settings
 */
export const isSafe = (text: string, config?: FilterConfig): boolean => {
  if (config) {
    return new AIContentFilter(config).isSafe(text);
  }
  return getDefaultFilter().isSafe(text);
};

/**
 * Quick text cleaning with default settings
 */
export const clean = (text: string, config?: FilterConfig): string => {
  if (config) {
    return new AIContentFilter(config).clean(text);
  }
  return getDefaultFilter().clean(text);
};

/**
 * Get flagged words with default settings
 */
export const getFlaggedWords = (
  text: string,
  config?: FilterConfig
): string[] => {
  if (config) {
    return new AIContentFilter(config).getFlaggedWords(text);
  }
  return getDefaultFilter().getFlaggedWords(text);
};

// Default export
export default AIContentFilter;
