import { FilterConfig, ModerationResult } from "./types";
import { DETECTION_CATEGORIES } from "./wordLists";

/**
 * Default configuration for the content filter
 */
const DEFAULT_CONFIG: Required<FilterConfig> = {
  enableProfanityFilter: true,
  enableExplicitFilter: true,
  enableViolenceFilter: true,
  enableSelfHarmFilter: true,
  enableDrugsFilter: false,
  enableHateSpeechFilter: true,
  enableMildFilter: false, // Disabled by default - allows contextual usage
  customBannedWords: [],
  allowedWords: [],
  caseSensitive: false,
  strictWordBoundaries: true,
};

/**
 * AI Content Filter - Main class for content moderation
 */
export class AIContentFilter {
  private config: Required<FilterConfig>;
  private bannedWords: Set<string>;
  // Phrases are kept in a separate set so moderate() never has to re-scan
  // the full bannedWords set looking for spaces on every call.
  private bannedPhrases: Set<string>;
  private allowedWords: Set<string>;
  // Reverse-lookup map so getCategoryForWord() is O(1) instead of O(n).
  private wordToCategory: Map<string, string>;
  // Tracks words explicitly removed at runtime so they stay removed across
  // updateConfig() calls, even if they originate from a built-in category.
  private _removedWords: Set<string>;

  constructor(config: FilterConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.bannedWords = new Set();
    this.bannedPhrases = new Set();
    this.allowedWords = new Set(this.config.allowedWords);
    this.wordToCategory = new Map();
    this._removedWords = new Set();
    this.initializeBannedWords();
  }

  /**
   * Initialize the banned words list based on configuration
   */
  private initializeBannedWords(): void {
    // Add words from enabled categories
    Object.entries(DETECTION_CATEGORIES).forEach(([categoryName, category]) => {
      if (this.shouldIncludeCategory(categoryName)) {
        category.keywords.forEach((word) => {
          const processedWord = this.config.caseSensitive
            ? word
            : word.toLowerCase();
          this.bannedWords.add(processedWord);
          this.wordToCategory.set(processedWord, categoryName);
          if (processedWord.includes(" ")) {
            this.bannedPhrases.add(processedWord);
          }
        });
      }
    });

    // Add custom banned words
    this.config.customBannedWords.forEach((word) => {
      const processedWord = this.config.caseSensitive
        ? word
        : word.toLowerCase();
      this.bannedWords.add(processedWord);
      this.wordToCategory.set(processedWord, "custom");
      if (processedWord.includes(" ")) {
        this.bannedPhrases.add(processedWord);
      }
    });

    // Re-apply explicit runtime removals so they survive updateConfig() calls,
    // even for words that originate from a built-in category.
    this._removedWords.forEach((word) => {
      this.bannedWords.delete(word);
      this.wordToCategory.delete(word);
      this.bannedPhrases.delete(word);
    });
  }

  /**
   * Check if a category should be included based on config
   */
  private shouldIncludeCategory(categoryName: string): boolean {
    switch (categoryName) {
      case "profanity":
        return this.config.enableProfanityFilter;
      case "explicit":
        return this.config.enableExplicitFilter;
      case "violence":
        return this.config.enableViolenceFilter;
      case "self_harm":
        return this.config.enableSelfHarmFilter;
      case "drugs":
        return this.config.enableDrugsFilter;
      case "hate":
        return this.config.enableHateSpeechFilter;
      case "mild":
        return this.config.enableMildFilter;
      default:
        return false; // Don't include unknown categories
    }
  }

  /**
   * Normalize text for processing
   */
  private normalizeText(text: string): string {
    if (!this.config.caseSensitive) {
      text = text.toLowerCase();
    }

    // Replace common character substitutions
    const substitutions: Record<string, string> = {
      "@": "a",
      "3": "e",
      "1": "i",
      "0": "o",
      "5": "s",
      "7": "t",
      $: "s",
      "!": "i",
    };

    let normalized = text;
    Object.entries(substitutions).forEach(([char, replacement]) => {
      // Escape special regex characters
      const escapedChar = char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      normalized = normalized.replace(
        new RegExp(escapedChar, "g"),
        replacement
      );
    });

    return normalized;
  }

  /**
   * Extract words from text
   */
  private extractWords(text: string): string[] {
    // Remove punctuation and split by whitespace
    const cleanText = text.replace(/[^\w\s]/g, " ");
    return cleanText.split(/\s+/).filter((word) => word.length > 0);
  }

  /**
   * Check if a word matches any banned word
   */
  private isWordBanned(word: string): {
    isBanned: boolean;
    matchedWord?: string;
    category?: string;
  } {
    const normalizedWord = this.normalizeText(word);

    // Check if word is in allowed list
    if (this.allowedWords.has(normalizedWord)) {
      return { isBanned: false };
    }

    // Check exact matches
    if (this.bannedWords.has(normalizedWord)) {
      return {
        isBanned: true,
        matchedWord: normalizedWord,
        category: this.getCategoryForWord(normalizedWord),
      };
    }

    // Check for partial matches if strict word boundaries is disabled
    if (!this.config.strictWordBoundaries) {
      for (const bannedWord of this.bannedWords) {
        if (
          normalizedWord.includes(bannedWord) ||
          bannedWord.includes(normalizedWord)
        ) {
          return {
            isBanned: true,
            matchedWord: bannedWord,
            category: this.getCategoryForWord(bannedWord),
          };
        }
      }
    }

    return { isBanned: false };
  }

  /**
   * Get category for a specific word — O(1) via reverse-lookup map.
   */
  private getCategoryForWord(word: string): string {
    return this.wordToCategory.get(word) ?? "custom";
  }

  /**
   * Get severity for categories
   */
  private getSeverityForCategories(
    categories: string[]
  ): "low" | "medium" | "high" {
    if (
      categories.some((cat) => DETECTION_CATEGORIES[cat]?.severity === "high")
    ) {
      return "high";
    }
    if (
      categories.some((cat) => DETECTION_CATEGORIES[cat]?.severity === "medium")
    ) {
      return "medium";
    }
    return "low";
  }

  /**
   * Clean text by replacing banned words
   */
  private cleanText(text: string, flaggedWords: string[]): string {
    let cleaned = text;

    flaggedWords.forEach((word) => {
      const replacement = "*".repeat(word.length);
      const regex = new RegExp(
        `\\b${word}\\b`,
        this.config.caseSensitive ? "g" : "gi"
      );
      cleaned = cleaned.replace(regex, replacement);
    });

    return cleaned;
  }

  /**
   * Main moderation function
   */
  public moderate(text: string): ModerationResult {
    if (!text || typeof text !== "string") {
      return {
        isSafe: true,
        flaggedWords: [],
        categories: [],
        confidence: 0,
        originalText: text || "",
        cleanedText: text || "",
        severity: "low",
      };
    }

    const flaggedWords: string[] = [];
    const categories: Set<string> = new Set();
    const normalizedText = this.normalizeText(text);

    // First, check for multi-word phrases (higher priority).
    // bannedPhrases is pre-populated at init — no per-call filtering needed.
    this.bannedPhrases.forEach((bannedPhrase) => {
      const regex = this.config.strictWordBoundaries
        ? new RegExp(
            `\\b${bannedPhrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
            this.config.caseSensitive ? "g" : "gi"
          )
        : new RegExp(
            bannedPhrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
            this.config.caseSensitive ? "g" : "gi"
          );

      if (regex.test(this.config.caseSensitive ? text : normalizedText)) {
        flaggedWords.push(bannedPhrase);
        const category = this.getCategoryForWord(bannedPhrase);
        if (category) {
          categories.add(category);
        }
      }
    });

    // Then check individual words (only if not part of an already flagged phrase)
    const words = this.extractWords(text);
    words.forEach((word) => {
      const result = this.isWordBanned(word);
      if (result.isBanned && result.matchedWord) {
        // Check if this word is part of an already detected phrase
        const isPartOfPhrase = flaggedWords.some(
          (flaggedPhrase) =>
            flaggedPhrase.includes(" ") &&
            flaggedPhrase.includes(result.matchedWord!)
        );

        if (!isPartOfPhrase) {
          flaggedWords.push(result.matchedWord);
          if (result.category) {
            categories.add(result.category);
          }
        }
      }
    });

    const categoriesArray = Array.from(categories);
    const isSafe = flaggedWords.length === 0;
    const severity = this.getSeverityForCategories(categoriesArray);
    const confidence =
      flaggedWords.length > 0 ? Math.min(flaggedWords.length * 0.25, 1.0) : 0;

    return {
      isSafe,
      reason: !isSafe
        ? `Content contains ${categoriesArray.join(", ")} violations`
        : undefined,
      flaggedWords: [...new Set(flaggedWords)], // Remove duplicates
      categories: categoriesArray,
      confidence,
      originalText: text,
      cleanedText: this.cleanText(text, flaggedWords),
      severity,
    };
  }

  /**
   * Quick boolean check if content is safe
   */
  public isSafe(text: string): boolean {
    return this.moderate(text).isSafe;
  }

  /**
   * Get only flagged words
   */
  public getFlaggedWords(text: string): string[] {
    return this.moderate(text).flaggedWords;
  }

  /**
   * Get cleaned version of text
   */
  public clean(text: string): string {
    return this.moderate(text).cleanedText;
  }

  /**
   * Add custom words to banned list.
   * Syncs back to config so a subsequent updateConfig() call preserves them.
   */
  public addBannedWords(words: string[]): void {
    words.forEach((word) => {
      const processedWord = this.config.caseSensitive
        ? word
        : word.toLowerCase();
      this.bannedWords.add(processedWord);
      this.wordToCategory.set(processedWord, "custom");
      if (processedWord.includes(" ")) {
        this.bannedPhrases.add(processedWord);
      }
      // If previously removed, un-remove it.
      this._removedWords.delete(processedWord);
    });
    // Keep config in sync so updateConfig() doesn't wipe these additions.
    this.config.customBannedWords = Array.from(
      new Set([...this.config.customBannedWords, ...words])
    );
  }

  /**
   * Remove words from banned list.
   * Syncs back to config so a subsequent updateConfig() call preserves the removal.
   */
  public removeBannedWords(words: string[]): void {
    const removedNormalized = new Set(
      words.map((w) => (this.config.caseSensitive ? w : w.toLowerCase()))
    );
    words.forEach((word) => {
      const processedWord = this.config.caseSensitive
        ? word
        : word.toLowerCase();
      this.bannedWords.delete(processedWord);
      this.wordToCategory.delete(processedWord);
      this.bannedPhrases.delete(processedWord);
      // Record removal so initializeBannedWords() re-applies it after any
      // future updateConfig() call, even for built-in category words.
      this._removedWords.add(processedWord);
    });
    // Keep config in sync for custom words.
    this.config.customBannedWords = this.config.customBannedWords.filter(
      (w) =>
        !removedNormalized.has(
          this.config.caseSensitive ? w : w.toLowerCase()
        )
    );
  }

  /**
   * Add words to allowed list.
   * Syncs back to config so a subsequent updateConfig() call preserves them.
   */
  public addAllowedWords(words: string[]): void {
    words.forEach((word) => {
      const processedWord = this.config.caseSensitive
        ? word
        : word.toLowerCase();
      this.allowedWords.add(processedWord);
    });
    // Keep config in sync so updateConfig() doesn't wipe these additions.
    this.config.allowedWords = Array.from(
      new Set([...this.config.allowedWords, ...words])
    );
  }

  /**
   * Get current configuration
   */
  public getConfig(): FilterConfig {
    return { ...this.config };
  }

  /**
   * Update configuration
   */
  public updateConfig(newConfig: Partial<FilterConfig>): void {
    this.config = { ...this.config, ...newConfig };
    this.bannedWords.clear();
    this.bannedPhrases.clear();
    this.wordToCategory.clear();
    this.allowedWords = new Set(this.config.allowedWords);
    this.initializeBannedWords();
  }
}
