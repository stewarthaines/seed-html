/**
 * Sample Content Generator - Translation Content System
 *
 * Generates localized sample EPUB content from translation catalogs for the enhanced
 * "Create New" workspace feature. Uses the existing i18n system to provide scalable
 * locale support through translation-only additions.
 */

import type { TranslationCatalog } from '../i18n/types.js';
import type { DemoChapter, SampleContentKey } from './types.js';
import { SAMPLE_MSGIDS } from './types.js';

/**
 * Sample Content Generator for creating localized EPUB content
 */
export class SampleContentGenerator {
  constructor(private catalogs: Record<string, TranslationCatalog>) {}

  /** The locale's translation of a key, or undefined when it has none. */
  private translation(locale: string, key: SampleContentKey): string | undefined {
    const text = this.catalogs[locale]?.messages[key];
    return text?.trim() ? text : undefined;
  }

  /**
   * Generate chapter content for the specified locale. Most languages a book can
   * be written in have no translated sample, so a locale without the whole
   * chapter gets the English one, which is the msgids themselves.
   */
  async generateLocalizedChapters(locale: string): Promise<DemoChapter[]> {
    const title = this.translation(locale, SAMPLE_MSGIDS.chapter1Title);
    const content = this.translation(locale, SAMPLE_MSGIDS.chapter1Content);
    const translated = title !== undefined && content !== undefined;

    return [
      {
        // Zero-padded two digits to match auto-numbered chapters added later
        // (generateUniqueChapterId → chapterNN), so the first chapter is chapter01.
        id: 'chapter01',
        title: translated ? title : SAMPLE_MSGIDS.chapter1Title,
        content: translated ? content : SAMPLE_MSGIDS.chapter1Content,
        linear: true,
        mediaType: 'application/xhtml+xml',
      },
    ];
  }
}
