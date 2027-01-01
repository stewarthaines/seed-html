/**
 * The measuring half of the accessible PDF, built into a file of its own
 * (`pdf/measure.js`, build-scripts/pdf-measure.js) because it is of no use from
 * disk: `describeBook` (accessible-pdf.ts) loads it when a PDF is made. The app
 * itself takes only types from here, or this code goes into the app as well.
 */
import { collectFontFaces, loadFontFiles } from './font-files.js';
import { loadImageFiles } from './image-files.js';
import { describePages, type PageDescription } from './page-description.js';

export interface Measurements {
  description: PageDescription;
  /** One file per `description.fonts` entry, in order. */
  fonts: ArrayBuffer[];
  /** One JPEG or PNG file per `description.images` entry, in order. */
  images: ArrayBuffer[];
  /** Font families with no face in the book. */
  missingFonts: string[];
}

/**
 * Measure a laid-out book and gather its font and image files, while the
 * frame's blob URLs still work. The app passes in `unreadableImage`, the error
 * for an image that can't be read, since this file carries no translations.
 */
export async function measureBook(
  doc: Document,
  book: { title: string; unreadableImage: string }
): Promise<Measurements> {
  const description = describePages(doc, { title: book.title });
  const { files, missing } = await loadFontFiles(collectFontFaces(doc), description.fonts);
  const images = await loadImageFiles(description, book.unreadableImage);
  return { description, fonts: files, images, missingFonts: missing };
}
