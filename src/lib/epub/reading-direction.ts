/**
 * The book's Reading Direction: which way its lines run and its pages turn, as
 * one choice. It is stored in two places, which must agree: the spine's page
 * progression, and for vertical text the package's `primary-writing-mode`, the
 * name Kindle gives it. An author sets both here and neither alone.
 */
import { isRtlLanguage, VERTICAL_WRITING_MODE, WRITING_MODE_META } from './language-direction.js';
import {
  isVerticalBook,
  primaryLanguage,
  setCustomMetaValue,
  type EPUBMetadata,
} from './opf-utils.js';

export type ReadingDirection = 'default' | 'ltr' | 'rtl' | 'vertical';

/** Chinese, Japanese and Korean: the languages set in vertical lines. */
const VERTICAL_LANGUAGES = new Set(['ja', 'zh', 'ko', 'yue', 'wuu', 'nan', 'hak', 'lzh']);

type Directed = Partial<
  Pick<EPUBMetadata, 'language' | 'customMeta' | 'pageProgressionDirection' | 'renditionLayout'>
>;

/** Whether to offer vertical text for a language. */
export function isVerticalLanguage(language: string | null | undefined): boolean {
  return VERTICAL_LANGUAGES.has((language ?? '').toLowerCase().split(/[-_]/)[0]);
}

export function readingDirection(metadata: Directed | undefined): ReadingDirection {
  if (isVerticalBook(metadata)) return 'vertical';
  const setting = metadata?.pageProgressionDirection;
  return setting === 'ltr' || setting === 'rtl' ? setting : 'default';
}

/** The metadata changes that give a book this direction. */
export function readingDirectionUpdates(
  metadata: Directed,
  direction: ReadingDirection
): Pick<EPUBMetadata, 'pageProgressionDirection' | 'customMeta'> {
  const vertical = direction === 'vertical';
  let customMeta = metadata.customMeta ?? [];
  // Another value of the tag, such as a comic's, is not this setting's to remove.
  if (vertical || isVerticalBook(metadata)) {
    customMeta = setCustomMetaValue(
      customMeta,
      WRITING_MODE_META,
      'name',
      vertical ? VERTICAL_WRITING_MODE : ''
    );
  }
  return { pageProgressionDirection: vertical ? 'default' : direction, customMeta };
}

/**
 * The direction to keep with a book's language edition. The package records the
 * page progression a language implies, so one that says no more than the
 * language does is Automatic, and doesn't follow the book into another language.
 */
export function editionDirection(metadata: Directed): ReadingDirection {
  const direction = readingDirection(metadata);
  return direction === 'rtl' && isRtlLanguage(primaryLanguage(metadata)) ? 'default' : direction;
}

/** What a direction becomes in an edition that hasn't one of its own. */
export function directionInLanguage(
  direction: ReadingDirection,
  language: string
): ReadingDirection {
  return direction === 'vertical' && !isVerticalLanguage(language) ? 'default' : direction;
}

/** On the `<style>` the app writes for vertical text, so a PDF can carry it over. */
export const VERTICAL_STYLE_ATTR = 'data-seed-writing-mode';

/**
 * The rule that sets a document's lines vertically, for its `<head>`. It goes
 * before the book's stylesheets, so a book can set a chapter back. Apple Books
 * wants it on `<html>` or `<body>`, in the contents page as well.
 */
export const VERTICAL_STYLE =
  `<style ${VERTICAL_STYLE_ATTR}="${VERTICAL_WRITING_MODE}">html { -epub-writing-mode: ${VERTICAL_WRITING_MODE}; ` +
  `-webkit-writing-mode: ${VERTICAL_WRITING_MODE}; writing-mode: ${VERTICAL_WRITING_MODE}; }</style>`;
