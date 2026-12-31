/**
 * Utility functions for ManifestManager
 *
 * Media type detection from file names and content.
 */

/**
 * Utility class with static methods for manifest operations
 */
export class ManifestUtils {
  /**
   * Detect media type from filename and optional content
   * @param fileName - File name with extension
   * @param content - Optional file content for content-based detection
   * @returns Detected MIME type
   */
  static detectMediaType(fileName: string, content?: ArrayBuffer): string {
    const extension = this.getFileExtension(fileName).toLowerCase();

    // Primary detection based on file extension
    const extensionMap: Record<string, string> = {
      // Text formats
      xhtml: 'application/xhtml+xml',
      html: 'text/html',
      htm: 'text/html',
      css: 'text/css',
      js: 'application/javascript',
      json: 'application/json',
      xml: 'application/xml',
      txt: 'text/plain',

      // Image formats
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      gif: 'image/gif',
      webp: 'image/webp',
      svg: 'image/svg+xml',
      bmp: 'image/bmp',
      ico: 'image/x-icon',

      // Audio formats
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg',
      wav: 'audio/wav',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
      flac: 'audio/flac',

      // Video formats
      mp4: 'video/mp4',
      webm: 'video/webm',
      ogv: 'video/ogg',
      avi: 'video/x-msvideo',
      mov: 'video/quicktime',

      // Font formats
      ttf: 'font/ttf',
      otf: 'font/otf',
      woff: 'font/woff',
      woff2: 'font/woff2',
      eot: 'application/vnd.ms-fontobject',

      // Document formats
      pdf: 'application/pdf',
      epub: 'application/epub+zip',
      zip: 'application/zip',
    };

    // Try extension-based detection first
    const detectedType = extensionMap[extension];
    if (detectedType) {
      return detectedType;
    }

    // Content-based detection if content is provided
    if (content && content.byteLength > 0) {
      return this.detectMediaTypeFromContent(content);
    }

    // Fallback to generic binary type
    return 'application/octet-stream';
  }

  /**
   * Detect media type from file content (magic bytes)
   * @param content - File content as ArrayBuffer
   * @returns Detected MIME type
   */
  private static detectMediaTypeFromContent(content: ArrayBuffer): string {
    const bytes = new Uint8Array(content);

    // Check for common file signatures (magic bytes)
    if (bytes.length >= 8) {
      // PNG: 89 50 4E 47 0D 0A 1A 0A
      if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
        return 'image/png';
      }

      // JPEG: FF D8 FF
      if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return 'image/jpeg';
      }

      // GIF: 47 49 46 38
      if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
        return 'image/gif';
      }

      // PDF: 25 50 44 46
      if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
        return 'application/pdf';
      }

      // ZIP/EPUB: 50 4B 03 04 or 50 4B 05 06
      if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
        return 'application/zip';
      }
    }

    // Check for text content (UTF-8 or ASCII)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(content);
      if (text.includes('<?xml')) {
        return 'application/xml';
      }
      if (text.includes('<html') || text.includes('<!DOCTYPE html')) {
        return 'text/html';
      }
      return 'text/plain';
    } catch {
      // Not valid UTF-8 text
    }

    return 'application/octet-stream';
  }

  /**
   * Extract file extension from filename
   * @param fileName - File name
   * @returns File extension (without dot)
   */
  static getFileExtension(fileName: string): string {
    const lastDot = fileName.lastIndexOf('.');
    return lastDot !== -1 ? fileName.slice(lastDot + 1) : '';
  }
}
