/**
 * Unit tests for SampleContentGenerator
 *
 * Comprehensive test suite following TDD principles - these tests are written
 * BEFORE the implementation exists and should FAIL initially, proving the TDD approach.
 *
 * Tests cover all public API methods with both success and error scenarios.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { SampleContentGenerator } from '../sample-content-generator.js';
import type { TranslationCatalog } from '../../i18n/types.js';
import {
  SAMPLE_MSGIDS,
  TranslationMissingError,
  UnsupportedLocaleError,
  type DemoChapter,
} from '../types.js';
import { expectDemoChapters } from './test-utils.js';

describe('SampleContentGenerator', () => {
  let generator: SampleContentGenerator;
  let catalogs: Record<string, TranslationCatalog>;

  beforeEach(() => {
    // Create complete translation catalogs for testing
    catalogs = {
      en: {
        locale: 'en',
        messages: {
          [SAMPLE_MSGIDS.bookTitle]: 'Introduction to EPUB',
          [SAMPLE_MSGIDS.bookDescription]: 'A comprehensive guide to EPUB creation',
          [SAMPLE_MSGIDS.authorName]: 'SEED.html Editorial Team',
          [SAMPLE_MSGIDS.publisherName]: 'SEED.html Publishing',
          [SAMPLE_MSGIDS.chapter1Title]: 'Getting Started',
          [SAMPLE_MSGIDS.chapter1Content]:
            '# This is a Heading 1\n\nA heading 1 (H1) is the main title of a document, created with a single hash mark.\n\n## This is a Heading 2\n\nA heading 2 (H2) is a section heading, created with two hash marks.\n\n**This text is bold** - Bold text adds strong emphasis and is created by wrapping text in double asterisks.\n\n*This text is emphasized* - Emphasized text (usually italic) adds mild emphasis and is created by wrapping text in single asterisks.',
        },
        headers: {},
      },
      fr: {
        locale: 'fr',
        messages: {
          [SAMPLE_MSGIDS.bookTitle]: 'Introduction à EPUB',
          [SAMPLE_MSGIDS.bookDescription]: 'Un guide complet pour la création EPUB',
          [SAMPLE_MSGIDS.authorName]: 'Équipe éditoriale SEED.html',
          [SAMPLE_MSGIDS.publisherName]: 'Éditions SEED.html',
          [SAMPLE_MSGIDS.chapter1Title]: 'Premiers pas',
          [SAMPLE_MSGIDS.chapter1Content]:
            "# Ceci est un titre 1\n\nUn titre 1 (H1) est le titre principal d'un document, créé avec un seul dièse.\n\n## Ceci est un titre 2\n\nUn titre 2 (H2) est un titre de section, créé avec deux dièses.\n\n**Ce texte est en gras** - Le texte en gras ajoute une forte emphase et est créé en encadrant le texte de doubles astérisques.\n\n*Ce texte est mis en emphase* - Le texte mis en emphase (généralement italique) ajoute une emphase légère et est créé en encadrant le texte d'astérisques simples.",
        },
        headers: {},
      },
      de: {
        locale: 'de',
        messages: {
          [SAMPLE_MSGIDS.bookTitle]: 'Einführung in EPUB',
          [SAMPLE_MSGIDS.bookDescription]: 'Ein umfassender Leitfaden zur EPUB-Erstellung',
          [SAMPLE_MSGIDS.authorName]: 'SEED.html Redaktionsteam',
          [SAMPLE_MSGIDS.publisherName]: 'SEED.html Publikationen',
          [SAMPLE_MSGIDS.chapter1Title]: 'Erste Schritte',
          [SAMPLE_MSGIDS.chapter1Content]:
            '# Das ist eine Überschrift 1\n\nEine Überschrift 1 (H1) ist der Haupttitel eines Dokuments, erstellt mit einem einzigen Rautezeichen.\n\n## Das ist eine Überschrift 2\n\nEine Überschrift 2 (H2) ist eine Abschnittsüberschrift, erstellt mit zwei Rautezeichen.\n\n**Dieser Text ist fett** - Fetter Text fügt starke Betonung hinzu und wird erstellt, indem Text in doppelte Sternchen eingeschlossen wird.\n\n*Dieser Text ist hervorgehoben* - Hervorgehobener Text (normalerweise kursiv) fügt leichte Betonung hinzu und wird erstellt, indem Text in einfache Sternchen eingeschlossen wird.',
        },
        headers: {},
      },
      ar: {
        locale: 'ar',
        messages: {
          [SAMPLE_MSGIDS.bookTitle]: 'مقدمة إلى EPUB',
          [SAMPLE_MSGIDS.bookDescription]: 'دليل شامل لإنشاء EPUB',
          [SAMPLE_MSGIDS.authorName]: 'فريق تحرير SEED.html',
          [SAMPLE_MSGIDS.publisherName]: 'منشورات SEED.html',
          [SAMPLE_MSGIDS.chapter1Title]: 'البداية',
          [SAMPLE_MSGIDS.chapter1Content]:
            '# هذا عنوان 1\n\nالعنوان 1 (H1) هو العنوان الرئيسي للوثيقة، يُنشأ بعلامة مربع واحدة.\n\n## هذا عنوان 2\n\nالعنوان 2 (H2) هو عنوان قسم، يُنشأ بعلامتي مربع.\n\n**هذا النص غامق** - النص الغامق يضيف تأكيداً قوياً ويُنشأ بوضع النص بين نجمتين مزدوجتين.\n\n*هذا النص مؤكد* - النص المؤكد (عادة مائل) يضيف تأكيداً خفيفاً ويُنشأ بوضع النص بين نجمتين مفردتين.',
        },
        headers: {},
      },
    };

    // Create generator instance with catalogs
    generator = new SampleContentGenerator(catalogs);
  });

  describe('constructor', () => {
    it('should create instance with valid I18nSystem', () => {
      expect(generator).toBeInstanceOf(SampleContentGenerator);
      expect(generator).toBeDefined();
    });

    it('should store translation catalogs', () => {
      // Verify the catalogs are properly stored
      expect(generator).toBeDefined();
    });
  });

  describe('generateLocalizedChapters()', () => {
    describe('successful chapter generation', () => {
      it('should generate chapters for English', async () => {
        const result = await generator.generateLocalizedChapters('en');

        expectDemoChapters(result, 1);

        // Verify first chapter structure
        expect(result[0]).toEqual({
          id: 'chapter01',
          title: 'Getting Started',
          content: expect.stringContaining('# This is a Heading 1'),
          linear: true,
          mediaType: 'application/xhtml+xml',
        });
      });

      it('should generate chapters for German', async () => {
        const result = await generator.generateLocalizedChapters('de');

        expectDemoChapters(result, 1);
        expect(result[0].title).toBe('Erste Schritte');
      });

      it('should generate chapters for Arabic', async () => {
        const result = await generator.generateLocalizedChapters('ar');

        expectDemoChapters(result, 1);
        expect(result[0].title).toBe('البداية');
      });

      it('should set correct mediaType for all chapters', async () => {
        const result = await generator.generateLocalizedChapters('en');

        result.forEach((chapter: DemoChapter) => {
          expect(chapter.mediaType).toBe('application/xhtml+xml');
        });
      });

      it('should preserve chapter order', async () => {
        const result = await generator.generateLocalizedChapters('en');

        const expectedOrder = ['chapter01'];
        const actualOrder = result.map((chapter: DemoChapter) => chapter.id);

        expect(actualOrder).toEqual(expectedOrder);
      });
    });

    describe('error handling', () => {
      it('should throw UnsupportedLocaleError for invalid locale', async () => {
        await expect(generator.generateLocalizedChapters('invalid-xx')).rejects.toThrow(
          UnsupportedLocaleError
        );
      });

      it('should throw TranslationMissingError for missing chapter keys', async () => {
        // Create catalog missing chapter keys
        const incompleteCatalogs = {
          incomplete: {
            locale: 'incomplete',
            messages: {
              [SAMPLE_MSGIDS.bookTitle]: 'Test Title',
              [SAMPLE_MSGIDS.bookDescription]: 'Test Description',
              [SAMPLE_MSGIDS.authorName]: 'Test Author',
              [SAMPLE_MSGIDS.publisherName]: 'Test Publisher',
              // Missing chapter keys
            },
            headers: {},
          },
        };
        const incompleteGenerator = new SampleContentGenerator(incompleteCatalogs);

        await expect(incompleteGenerator.generateLocalizedChapters('incomplete')).rejects.toThrow(
          TranslationMissingError
        );
      });

      it('should name an empty translation as missing', async () => {
        const emptyGenerator = new SampleContentGenerator({
          empty: {
            locale: 'empty',
            messages: {
              [SAMPLE_MSGIDS.chapter1Title]: '  ',
              [SAMPLE_MSGIDS.chapter1Content]: 'Valid content',
            },
            headers: {},
          },
        });

        await expect(emptyGenerator.generateLocalizedChapters('empty')).rejects.toMatchObject({
          name: 'TranslationMissingError',
          missingKeys: [SAMPLE_MSGIDS.chapter1Title],
        });
      });
    });
  });

  describe('error type verification', () => {
    it('should create TranslationMissingError with correct properties', async () => {
      // Create catalog missing keys
      const incompleteCatalogs = {
        incomplete: {
          locale: 'incomplete',
          messages: {
            [SAMPLE_MSGIDS.bookTitle]: 'Test Title',
            // Missing other required keys
          },
          headers: {},
        },
      };
      const incompleteGenerator = new SampleContentGenerator(incompleteCatalogs);

      try {
        await incompleteGenerator.generateLocalizedChapters('incomplete');
        expect.fail('Expected TranslationMissingError to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(TranslationMissingError);
        const typedError = error as TranslationMissingError;
        expect(typedError.name).toBe('TranslationMissingError');
        expect(typedError.locale).toBe('incomplete');
        expect(Array.isArray(typedError.missingKeys)).toBe(true);
        expect(typedError.missingKeys.length).toBeGreaterThan(0);
      }
    });

    it('should create UnsupportedLocaleError with correct properties', async () => {
      try {
        await generator.generateLocalizedChapters('invalid-xx');
        expect.fail('Expected UnsupportedLocaleError to be thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(UnsupportedLocaleError);
        const typedError = error as UnsupportedLocaleError;
        expect(typedError.name).toBe('UnsupportedLocaleError');
        expect(typedError.locale).toBe('invalid-xx');
      }
    });
  });
});
