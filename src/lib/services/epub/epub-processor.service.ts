/**
 * EPUBProcessor - Clean Service Architecture Implementation
 *
 * Thin wrapper over existing EPUBUnpacker, EPUBPackager, and OPFUtils components
 * providing a clean service interface for EPUB operations.
 */

import type { FileStorageAPI } from '../../storage/index.js';
import { EPUBUnpacker } from '../../epub/EPUBUnpacker.js';
import { EPUBPackager } from '../../epub/EPUBPackager.js';
import { OPFUtils } from '../../epub/opf-utils.js';

// Service error types
export class EPUBProcessorError extends Error {
  constructor(
    message: string,
    public code: string
  ) {
    super(message);
    this.name = 'EPUBProcessorError';
  }
}

/**
 * EPUBProcessor - Single responsibility for EPUB processing operations
 */
export class EPUBProcessor {
  private epubUnpacker: EPUBUnpacker;
  private epubPackager: EPUBPackager;

  constructor(private fileStorage: FileStorageAPI) {
    this.epubUnpacker = new EPUBUnpacker();
    this.epubPackager = new EPUBPackager();
  }

  // ============================================================================
  // EPUB Unpacking Operations
  // ============================================================================

  /**
   * Unpack EPUB file to workspace
   */
  async unpackEPUB(
    file: File,
    workspaceId: string
  ): Promise<import('../../epub/EPUBUnpacker.js').UnpackResult> {
    try {
      // Ensure storage is initialized
      if (!this.fileStorage.isInitialized()) {
        await this.fileStorage.init();
      }

      return await this.epubUnpacker.unpackEPUB(file, workspaceId);
    } catch (error) {
      throw new EPUBProcessorError(
        `Failed to unpack EPUB: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'EPUB_UNPACK_ERROR'
      );
    }
  }

  // ============================================================================
  // EPUB Packaging Operations
  // ============================================================================

  /**
   * Package workspace into EPUB file
   */
  async packageEPUB(
    workspaceId: string,
    options?: import('../../epub/EPUBPackager.js').PackageOptions
  ): Promise<import('../../epub/EPUBPackager.js').PackageResult> {
    try {
      // Ensure storage is initialized
      if (!this.fileStorage.isInitialized()) {
        await this.fileStorage.init();
      }

      return await this.epubPackager.packageEPUB(workspaceId, options);
    } catch (error) {
      throw new EPUBProcessorError(
        `Failed to package EPUB: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'EPUB_PACKAGE_ERROR'
      );
    }
  }

  // ============================================================================
  // OPF Document Processing
  // ============================================================================

  /**
   * Generate OPF XML from document structure
   */
  generateOPFXML(opfDocument: import('../../epub/opf-utils.js').OPFDocument): string {
    try {
      return OPFUtils.generateOPFXML(opfDocument);
    } catch (error) {
      throw new EPUBProcessorError(
        `Failed to generate OPF XML: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'OPF_GENERATE_ERROR'
      );
    }
  }
}
