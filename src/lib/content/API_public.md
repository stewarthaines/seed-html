# Translation Content System Public API

## Overview

Public interface for the Translation Content System - generates localized sample EPUB content from translation catalogs for the enhanced "Create New" workspace feature, providing scalable locale support through translation-only additions.

## Constructor

```typescript
constructor(i18nSystem: I18nSystem)
```

**Input:**

- `i18nSystem: I18nSystem` - Internationalization system providing translation and locale services

**Side Effects:** Initializes internal i18n system reference for localized content generation

**Usage:**

```typescript
import { i18nService } from '$lib/i18n';
import { SampleContentGenerator } from '$lib/content';

// Standard usage with unified i18n service
const contentGenerator = new SampleContentGenerator(i18nService);

// Usage with custom i18n implementation (for testing)
const mockI18n = {
  translate: (key: string, params?: Record<string, any>) => key,
  getCurrentLocale: () => 'en',
  getAvailableLocales: () => [],
  hasTranslation: (locale: string, key: string) => true,
  isLocaleSupported: (locale: string) => true,
  isRTL: (locale: string) => false,
};
const testGenerator = new SampleContentGenerator(mockI18n);
```

**I18nSystem Interface:**

```typescript
interface I18nSystem {
  translate: (key: string, params?: Record<string, any>) => string;
  getCurrentLocale: () => string;
  getAvailableLocales: () => any[];
  hasTranslation: (locale: string, key: string) => boolean;
  isLocaleSupported: (locale: string) => boolean;
  isRTL: (locale: string) => boolean;
}
```

## Core Content Generation

### generateLocalizedChapters()

```typescript
generateLocalizedChapters(locale: string): Promise<DemoChapter[]>
```

Generate chapter content for the specified locale using translation keys.

## Public Type Definitions

### DemoChapter

```typescript
interface DemoChapter {
  id: string;
  title: string;
  content: string;
  linear: boolean;
  mediaType: string;
}
```

### SampleContentKey

```typescript
type SampleContentKey =
  | 'sample.book.title'
  | 'sample.book.description'
  | 'sample.author.name'
  | 'sample.publisher.name'
  | 'sample.prologue.title'
  | 'sample.prologue.content'
  | 'sample.chapter1.title'
  | 'sample.chapter1.content'
  | 'sample.chapter2.title'
  | 'sample.chapter2.content'
  | 'sample.appendix.title'
  | 'sample.appendix.content';
```

## Usage Examples

### Chapter Generation

```typescript
import { SampleContentGenerator } from '$lib/content';

// Generate the chapters for a locale
const chapters = await contentGenerator.generateLocalizedChapters('ja');

chapters.forEach(chapter => {
  console.log(`Chapter: ${chapter.title}`);
  console.log(`Content length: ${chapter.content.length} characters`);
  console.log(`Media type: ${chapter.mediaType}`);
});
```

## Error Handling

`generateLocalizedChapters()` may throw specific error types:

- `TranslationMissingError` - Required translation keys are missing or empty
- `UnsupportedLocaleError` - Locale not configured in system

```typescript
try {
  const chapters = await contentGenerator.generateLocalizedChapters('fr');
} catch (error) {
  if (error instanceof TranslationMissingError) {
    console.error('Missing French translations:', error.missingKeys);
    // Fall back to English
    const fallback = await contentGenerator.generateLocalizedChapters('en');
    return fallback;
  } else if (error instanceof UnsupportedLocaleError) {
    console.error('Unsupported locale:', error.locale);
    // Use default locale
    return await contentGenerator.generateLocalizedChapters('en');
  } else {
    throw error;
  }
}
```

## Translation Key Schema

The system uses a hierarchical translation key structure: `sample.{section}.{element}`

### Required Translation Keys

All locales must provide translations for these keys:

- `sample.book.title` - Book title
- `sample.book.description` - Book description
- `sample.author.name` - Author name
- `sample.publisher.name` - Publisher name
- `sample.prologue.title` - Prologue title
- `sample.prologue.content` - Prologue content (markdown)
- `sample.chapter1.title` - Chapter 1 title
- `sample.chapter1.content` - Chapter 1 content (markdown)
- `sample.chapter2.title` - Chapter 2 title
- `sample.chapter2.content` - Chapter 2 content (markdown)
- `sample.appendix.title` - Appendix title
- `sample.appendix.content` - Appendix content (markdown)

### Content Requirements

Each content key must provide:

- **Educational Value** - Explains EPUB and Active EPUB concepts
- **Progressive Complexity** - Builds from basic to advanced features
- **Formatting Examples** - Demonstrates markdown-style formatting
- **Technical Accuracy** - Correctly describes Active EPUB functionality

## Supported Locales

The Translation Content System supports all locales available in the i18n system:

- **English** (`en`) - Left-to-right, Latin script
- **German** (`de`) - Left-to-right, Latin script
- **Arabic** (`ar`) - Right-to-left, Arabic script
- **Hebrew** (`he`) - Right-to-left, Hebrew script
- **Japanese** (`ja`) - Left-to-right, Japanese scripts
- **Georgian** (`ka`) - Left-to-right, Georgian script
- **Chinese Traditional** (`zh-Hant`) - Left-to-right, Traditional Chinese

Each locale includes culturally appropriate content with proper formatting for the target script and reading direction.

## Integration Points

### With I18n System

The generator integrates with the existing i18n infrastructure for translation lookup and locale detection.

### With workspace creation

Used to generate localized sample content during workspace creation.

### With Universal Asset Generator

Coordinates with asset generation to ensure consistent locale handling across the workspace creation process.
