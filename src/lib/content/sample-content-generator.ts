/**
 * Sample Content Generator - Translation Content System
 *
 * Generates localized sample EPUB content from translation catalogs for the enhanced
 * "Create New" workspace feature. Uses the existing i18n system to provide scalable
 * locale support through translation-only additions.
 */

import type { TranslationCatalog } from '../i18n/types.js';
import type { DemoChapter, SampleContentKey } from './types.js';
import {
  SAMPLE_MSGIDS,
  TranslationMissingError as TranslationMissingErrorClass,
  UnsupportedLocaleError as UnsupportedLocaleErrorClass,
} from './types.js';

/** The source language: msgids ARE the English content, so 'en' is always complete */
const SOURCE_LOCALE = 'en';

/**
 * Sample Content Generator for creating localized EPUB content
 */
export class SampleContentGenerator {
  constructor(private catalogs: Record<string, TranslationCatalog>) {}

  /**
   * Simple translation method using direct catalog lookup
   */
  private translate(locale: string, key: string): string {
    const catalog = this.catalogs[locale];
    return catalog?.messages[key] || key;
  }

  /**
   * Check if a locale has all required translation keys
   */
  private isLocaleSupported(locale: string): boolean {
    return locale in this.catalogs;
  }

  /**
   * Check if a translation key exists for a locale. The source locale is complete
   * by definition — the msgid is the English content.
   */
  private hasTranslation(locale: string, key: string): boolean {
    if (locale === SOURCE_LOCALE) return this.isLocaleSupported(locale);

    const catalog = this.catalogs[locale];
    if (!catalog) return false;

    const translation = catalog.messages[key];
    return translation !== undefined && translation.trim() !== '';
  }

  /**
   * Generate chapter content for the specified locale
   */
  async generateLocalizedChapters(locale: string): Promise<DemoChapter[]> {
    // Validate locale support
    if (!this.isLocaleSupported(locale)) {
      throw new UnsupportedLocaleErrorClass(locale);
    }

    // Check for missing chapter translations
    const chapterKeys: SampleContentKey[] = [
      SAMPLE_MSGIDS.chapter1Title,
      SAMPLE_MSGIDS.chapter1Content,
    ];

    const missingKeys: string[] = [];
    for (const key of chapterKeys) {
      if (!this.hasTranslation(locale, key)) {
        missingKeys.push(key);
      }
    }

    if (missingKeys.length > 0) {
      throw new TranslationMissingErrorClass(locale, missingKeys);
    }

    return [
      {
        // Zero-padded two digits to match auto-numbered chapters added later
        // (generateUniqueChapterId → chapterNN), so the first chapter is chapter01.
        id: 'chapter01',
        title: this.translate(locale, SAMPLE_MSGIDS.chapter1Title),
        content: this.translate(locale, SAMPLE_MSGIDS.chapter1Content),
        linear: true,
        mediaType: 'application/xhtml+xml',
      },
    ];
  }
}
