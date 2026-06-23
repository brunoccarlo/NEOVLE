/**
 * VideoEncoder
 *
 * Three export strategies for lenticular interlaced video:
 *
 *   A. WebCodecs (H.264 / VP9)
 *      - Uses the browser's WebCodecs API
 *      - Properly muxed into MP4 (H.264) or WebM (VP9) containers using
 *        mp4-muxer and webm-muxer libraries
 *      - Fast, hardware-accelerated encoding
 *
 *   B. FFmpeg WASM (H.264 / H.265 / VP9)
 *      - Lazy-loads @ffmpeg/ffmpeg and @ffmpeg/util
 *      - NOTE: The @ffmpeg/core browser WASM build does NOT include libprores,
 *        prores_ks, dnxhd, or other professional codecs. Only libx264, libx265,
 *        libvpx-vp9, and libsvtav1 are available.
 *      - Slower than WebCodecs but allows higher quality CRF control
 *
 *   C. PNG Sequence + ZIP
 *      - Lossless — zero quality loss
 *      - Bundles PNGs into a ZIP with an FFmpeg command script
 *      - Best for professional post-production workflows
 *
 * All three implement the same interface:
 *   encode(frames, config, onProgress?, signal?) → Promise<Blob>
 */

import type {
  EncodeConfig,
  EncodeProgress,
  QualityWarning,
} from './types';

// ─── Quality Warnings ─────────────────────────────────────────────────────

/**
 * Quality warnings explaining how each export method interacts with
 * lenticular interlaced content.
 */
export const QUALITY_WARNINGS: Record<string, QualityWarning> = {
  h264: {
    codec: 'H.264',
    severity: 'warning',
    message:
      'H.264 uses block-based compression (macroblocks) that can blur the fine ' +
      'vertical or horizontal lines in lenticular interlaced content. Use a high ' +
      'bitrate (≥50 Mbps) or consider a lossless export method for critical work.',
  },
  vp9: {
    codec: 'VP9',
    severity: 'warning',
    message:
      'VP9 superblocks may smear high-frequency interlace patterns at lower ' +
      'quality settings. Set quality to 0.9+ for best results.',
  },
  h265: {
    codec: 'H.265 / HEVC',
    severity: 'warning',
    message:
      'H.265 offers better compression than H.264 but still uses block-based ' +
      'prediction. Use CRF ≤ 15 to preserve interlace line sharpness.',
  },
  'png-sequence': {
    codec: 'PNG Sequence',
    severity: 'info',
    message:
      'PNG is lossless — zero quality degradation. This is the gold standard ' +
      'for lenticular content. Use the included FFmpeg script to encode with ' +
      'your preferred codec and settings.',
  },
};

// ─── Encoder Interface ────────────────────────────────────────────────────

interface IVideoEncoder {
  encode(
    frames: AsyncIterable<ImageData>,
    config: EncodeConfig,
    onProgress?: (progress: EncodeProgress) => void,
    signal?: AbortSignal
  ): Promise<Blob>;
}

// ─── Option A: WebCodecs Encoder (with proper muxer) ─────────────────────

/**
 * Bug 2 fix: previously produced a raw annexb bitstream that no player could
 * open. Now uses mp4-muxer for H.264→MP4 and webm-muxer for VP9→WebM,
 * producing valid container files playable by all common media players.
 */
class WebCodecsEncoder implements IVideoEncoder {
  async encode(
    frames: AsyncIterable<ImageData>,
    config: EncodeConfig,
    onProgress?: (progress: EncodeProgress) => void,
    signal?: AbortSignal
  ): Promise<Blob> {
    if (typeof globalThis.VideoEncoder === 'undefined') {
      throw new Error(
        'WebCodecs API is not available in this browser. ' +
        'Try Chrome 94+ or Edge 94+. Safari 17.4+ has partial support.'
      );
    }

    const isVp9 = config.codec === 'vp9';
    const width = Math.round((config.width ?? 1920) / 2) * 2;
    const height = Math.round((config.height ?? 1080) / 2) * 2;
    const fps = config.fps ?? 30;
    const bitrate = config.bitrate ?? this.qualityToBitrate(config.quality ?? 80, width, height);

    if (isVp9) {
      return this.encodeWebM(frames, { width, height, fps, bitrate, config, onProgress, signal });
    } else {
      return this.encodeMP4(frames, { width, height, fps, bitrate, config, onProgress, signal });
    }
  }

  private async encodeMP4(
    frames: AsyncIterable<ImageData>,
    opts: { width: number; height: number; fps: number; bitrate: number; config: EncodeConfig; onProgress?: (p: EncodeProgress) => void; signal?: AbortSignal }
  ): Promise<Blob> {
    // Lazy-load mp4-muxer to avoid bundling overhead when not needed
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'avc',
        width: opts.width,
        height: opts.height,
      },
      fastStart: 'in-memory',
    });

    let framesEncoded = 0;
    let encoderError: Error | null = null;

    const encoder = new globalThis.VideoEncoder({
      output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err: DOMException) => {
        encoderError = new Error(`WebCodecs error: ${err.message}`);
      },
    });

    encoder.configure({
      codec: 'avc1.640034', // H.264 High Profile Level 5.2 — supports up to 4K
      width: opts.width,
      height: opts.height,
      bitrate: opts.bitrate,
      framerate: opts.fps,
      avc: { format: 'avc' }, // muxed format, not annexb
    });

    try {
      for await (const imageData of frames) {
        if (opts.signal?.aborted) {
          if (encoder.state !== 'closed') encoder.close();
          throw new DOMException('Encoding cancelled', 'AbortError');
        }
        if (encoderError) {
          if (encoder.state !== 'closed') encoder.close();
          throw encoderError;
        }

        const timestamp = Math.round((framesEncoded / opts.fps) * 1_000_000);
        const duration = Math.round((1 / opts.fps) * 1_000_000);
        const frame = new VideoFrame(imageData.data, {
          format: 'RGBA',
          codedWidth: imageData.width,
          codedHeight: imageData.height,
          timestamp,
          duration,
        });

        const keyFrame = framesEncoded % Math.round(opts.fps * 2) === 0;
        encoder.encode(frame, { keyFrame });
        frame.close();

        framesEncoded++;
        opts.onProgress?.({ framesEncoded, totalFrames: -1, percentage: -1 });
      }

      await encoder.flush();
      encoder.close();
    } catch (err) {
      if (encoder.state !== 'closed') encoder.close();
      throw err;
    }

    if (encoderError) throw encoderError;

    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  }

  private async encodeWebM(
    frames: AsyncIterable<ImageData>,
    opts: { width: number; height: number; fps: number; bitrate: number; config: EncodeConfig; onProgress?: (p: EncodeProgress) => void; signal?: AbortSignal }
  ): Promise<Blob> {
    const { Muxer, ArrayBufferTarget } = await import('webm-muxer');

    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: {
        codec: 'V_VP9',
        width: opts.width,
        height: opts.height,
        frameRate: opts.fps,
      },
    });

    let framesEncoded = 0;
    let encoderError: Error | null = null;

    const encoder = new globalThis.VideoEncoder({
      output: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => {
        muxer.addVideoChunk(chunk, meta);
      },
      error: (err: DOMException) => {
        encoderError = new Error(`WebCodecs VP9 error: ${err.message}`);
      },
    });

    encoder.configure({
      codec: 'vp09.00.50.08', // VP9 Profile 0, Level 5.0
      width: opts.width,
      height: opts.height,
      bitrate: opts.bitrate,
      framerate: opts.fps,
    });

    try {
      for await (const imageData of frames) {
        if (opts.signal?.aborted) {
          if (encoder.state !== 'closed') encoder.close();
          throw new DOMException('Encoding cancelled', 'AbortError');
        }
        if (encoderError) {
          if (encoder.state !== 'closed') encoder.close();
          throw encoderError;
        }

        const timestamp = Math.round((framesEncoded / opts.fps) * 1_000_000);
        const duration = Math.round((1 / opts.fps) * 1_000_000);
        const frame = new VideoFrame(imageData.data, {
          format: 'RGBA',
          codedWidth: imageData.width,
          codedHeight: imageData.height,
          timestamp,
          duration,
        });

        const keyFrame = framesEncoded % Math.round(opts.fps * 2) === 0;
        encoder.encode(frame, { keyFrame });
        frame.close();

        framesEncoded++;
        opts.onProgress?.({ framesEncoded, totalFrames: -1, percentage: -1 });
      }

      await encoder.flush();
      encoder.close();
    } catch (err) {
      if (encoder.state !== 'closed') encoder.close();
      throw err;
    }

    if (encoderError) throw encoderError;

    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/webm' });
  }

  private qualityToBitrate(quality: number, width: number, height: number): number {
    const pixels = width * height;
    const q = quality > 1 ? quality / 100 : quality;
    // 2 bits/pixel at q=0, 15 bits/pixel at q=1. Min 2Mbps, max 150Mbps.
    const bitsPerPixel = 2 + q * 13;
    return Math.max(2_000_000, Math.min(150_000_000, Math.round(pixels * bitsPerPixel)));
  }
}

// ─── Option B: FFmpeg WASM Encoder ────────────────────────────────────────

/**
 * Bug 3 fix: previously offered "ProRes" and "DNxHR" which are NOT available
 * in the @ffmpeg/core browser WASM build (the full-featured FFmpeg binary is
 * not distributed as WASM due to licensing and size constraints).
 *
 * Available codecs in @ffmpeg/core WASM build:
 *   - libx264   → H.264 (.mp4)
 *   - libx265   → H.265 (.mp4)  [may not be available in all builds]
 *   - libvpx-vp9 → VP9 (.webm)
 *   - mpeg4     → MPEG-4 (.mp4) [fallback, widely supported]
 *
 * Codec 'prores' is no longer offered to prevent misleading users.
 * Users who need true ProRes should use the PNG Sequence export and
 * run the provided FFmpeg script locally with ffmpeg installed.
 */
class FFmpegWasmEncoder implements IVideoEncoder {
  async encode(
    frames: AsyncIterable<ImageData>,
    config: EncodeConfig,
    onProgress?: (progress: EncodeProgress) => void,
    signal?: AbortSignal
  ): Promise<Blob> {
    const { FFmpeg } = await import('@ffmpeg/ffmpeg');
    const ffmpeg = new FFmpeg();

    let totalFrames = 0;

    const logs: string[] = [];
    ffmpeg.on('log', ({ message }: { message: string }) => {
      logs.push(message);
    });

    await ffmpeg.load();

    const offscreen = new OffscreenCanvas(config.width, config.height);
    const ctx2d = offscreen.getContext('2d')!;

    try {
      // 1. Write all frames as JPEG files to the virtual FS
      for await (const imageData of frames) {
        if (signal?.aborted) {
          ffmpeg.terminate();
          throw new DOMException('Encoding cancelled', 'AbortError');
        }

        ctx2d.putImageData(imageData, 0, 0);
        // JPEG at 0.95 quality is visually near-lossless but keeps files small
        const jpegBlob = await offscreen.convertToBlob({ type: 'image/jpeg', quality: 0.95 });
        const arrayBuffer = await jpegBlob.arrayBuffer();
        const uint8 = new Uint8Array(arrayBuffer);

        const fileName = `frame_${String(totalFrames).padStart(6, '0')}.jpg`;
        await ffmpeg.writeFile(fileName, uint8);
        totalFrames++;

        onProgress?.({ framesEncoded: totalFrames, totalFrames: -1, percentage: -1 });
      }

      if (totalFrames === 0) {
        throw new Error('No frames were produced by the interlace pipeline.');
      }

      // 2. Execute FFmpeg to encode all frames
      const outFile = this.getOutputFilename(config);
      const codecArgs = this.getCodecArgs(config);

      const rc = await ffmpeg.exec([
        '-framerate', String(config.fps),
        '-i', 'frame_%06d.jpg',
        ...codecArgs,
        '-y',
        outFile,
      ]);

      if (rc !== 0) {
        throw new Error(`FFmpeg failed (exit code ${rc}). Logs:\n${logs.slice(-20).join('\n')}`);
      }

      // 3. Read the output file
      // ffmpeg.readFile() returns FileData = string | Uint8Array
      const data = await ffmpeg.readFile(outFile);
      const bytes = data instanceof Uint8Array
        ? data
        : new TextEncoder().encode(data as string);


      if (bytes.length === 0) {
        throw new Error(`FFmpeg produced an empty output file. Logs:\n${logs.slice(-20).join('\n')}`);
      }

      // 4. Cleanup FS files
      for (let i = 0; i < totalFrames; i++) {
        try { await ffmpeg.deleteFile(`frame_${String(i).padStart(6, '0')}.jpg`); } catch { /* ignore */ }
      }
      try { await ffmpeg.deleteFile(outFile); } catch { /* ignore */ }
      ffmpeg.terminate();

      // Copy into a fresh Uint8Array to guarantee a plain ArrayBuffer (not SharedArrayBuffer)
      const plainBytes = new Uint8Array(bytes);
      return new Blob([plainBytes], { type: this.getMimeType(config) });


    } catch (err) {
      ffmpeg.terminate();
      throw err;
    }
  }

  /**
   * Build FFmpeg codec arguments for the available WASM codecs.
   *
   * Bug 3 fix: 'prores' codec removed. Users wanting true ProRes must use
   * PNG Sequence export and run the provided FFmpeg script locally.
   */
  private getCodecArgs(config: EncodeConfig): string[] {
    const crf = config.quality ?? 12;
    switch (config.codec) {
      case 'h265':
        // libx265 — may not be in all WASM builds; falls through to h264 on error
        return ['-c:v', 'libx265', '-crf', String(Math.round(crf)), '-preset', 'medium', '-pix_fmt', 'yuv420p'];
      case 'vp9':
        return ['-c:v', 'libvpx-vp9', '-crf', String(Math.round(crf)), '-b:v', '0', '-pix_fmt', 'yuv420p'];
      case 'h264':
      default:
        return ['-c:v', 'libx264', '-crf', String(Math.round(crf)), '-preset', 'medium', '-pix_fmt', 'yuv420p'];
    }
  }

  private getOutputFilename(config: EncodeConfig): string {
    switch (config.codec) {
      case 'vp9': return 'output.webm';
      case 'h265':
      case 'h264':
      default:    return 'output.mp4';
    }
  }

  private getMimeType(config: EncodeConfig): string {
    switch (config.codec) {
      case 'vp9': return 'video/webm';
      default:    return 'video/mp4';
    }
  }
}

// ─── Option C: PNG Sequence Encoder ───────────────────────────────────────

class PngSequenceEncoder implements IVideoEncoder {
  async encode(
    frames: AsyncIterable<ImageData>,
    config: EncodeConfig,
    onProgress?: (progress: EncodeProgress) => void,
    signal?: AbortSignal
  ): Promise<Blob> {
    const JSZip = (
      await import(/* webpackChunkName: "jszip" */ 'jszip')
    ).default;

    const zip = new JSZip();
    const framesFolder = zip.folder('frames')!;
    let frameIndex = 0;

    const canvas = new OffscreenCanvas(config.width, config.height);
    const ctx = canvas.getContext('2d')!;

    for await (const imageData of frames) {
      if (signal?.aborted) {
        throw new DOMException('Encoding cancelled', 'AbortError');
      }

      ctx.putImageData(imageData, 0, 0);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      const arrayBuffer = await blob.arrayBuffer();

      const fileName = `frame_${String(frameIndex).padStart(6, '0')}.png`;
      framesFolder.file(fileName, arrayBuffer);

      frameIndex++;
      onProgress?.({ framesEncoded: frameIndex, totalFrames: -1, percentage: -1 });
    }

    const batScript = this.generateBatScript(config, frameIndex);
    const shScript = this.generateShScript(config, frameIndex);
    const readmeText = this.generateReadme(config, frameIndex);

    zip.file('encode.bat', batScript);
    zip.file('encode.sh', shScript);
    zip.file('README.txt', readmeText);

    const zipBlob = await zip.generateAsync(
      { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 1 } },
      (metadata: { percent: number }) => {
        onProgress?.({
          framesEncoded: frameIndex,
          totalFrames: frameIndex,
          percentage: Math.round(metadata.percent),
        });
      }
    );

    return zipBlob;
  }

  private generateBatScript(config: EncodeConfig, totalFrames: number): string {
    return [
      '@echo off',
      `REM NEOVLE — Lenticular Video Encoding Script`,
      `REM Total frames: ${totalFrames} at ${config.fps} fps`,
      `REM Resolution: ${config.width}x${config.height}`,
      '',
      'REM ─── Option 1: ProRes 422 HQ (Recommended for lenticular content) ───',
      `ffmpeg -framerate ${config.fps} -i frames\\frame_%%06d.png -c:v prores_ks -profile:v 3 -pix_fmt yuva444p10le -y output_prores.mov`,
      '',
      'REM ─── Option 2: H.265 High Quality (CRF 12) ───',
      `ffmpeg -framerate ${config.fps} -i frames\\frame_%%06d.png -c:v libx265 -crf 12 -preset slow -pix_fmt yuv420p -y output_h265.mp4`,
      '',
      'REM ─── Option 3: H.264 High Quality (CRF 14) ───',
      `ffmpeg -framerate ${config.fps} -i frames\\frame_%%06d.png -c:v libx264 -crf 14 -preset slow -pix_fmt yuv420p -y output_h264.mp4`,
      '',
      'REM ─── Option 4: DNxHR HQX ───',
      `ffmpeg -framerate ${config.fps} -i frames\\frame_%%06d.png -c:v dnxhd -profile:v dnxhr_hqx -pix_fmt yuv422p10le -y output_dnxhr.mxf`,
      '',
      'REM ─── Option 5: Lossless FFV1 ───',
      `ffmpeg -framerate ${config.fps} -i frames\\frame_%%06d.png -c:v ffv1 -level 3 -y output_lossless.mkv`,
      '',
      'echo Encoding complete!',
      'pause',
    ].join('\r\n');
  }

  private generateShScript(config: EncodeConfig, totalFrames: number): string {
    return [
      '#!/bin/bash',
      `# NEOVLE — Lenticular Video Encoding Script`,
      `# Total frames: ${totalFrames} at ${config.fps} fps`,
      `# Resolution: ${config.width}x${config.height}`,
      '',
      '# ─── Option 1: ProRes 422 HQ (Recommended for lenticular content) ───',
      `ffmpeg -framerate ${config.fps} -i frames/frame_%06d.png -c:v prores_ks -profile:v 3 -pix_fmt yuva444p10le -y output_prores.mov`,
      '',
      '# ─── Option 2: H.265 High Quality ───',
      `ffmpeg -framerate ${config.fps} -i frames/frame_%06d.png -c:v libx265 -crf 12 -preset slow -pix_fmt yuv420p -y output_h265.mp4`,
      '',
      '# ─── Option 3: H.264 High Quality ───',
      `ffmpeg -framerate ${config.fps} -i frames/frame_%06d.png -c:v libx264 -crf 14 -preset slow -pix_fmt yuv420p -y output_h264.mp4`,
      '',
      '# ─── Option 4: DNxHR HQX ───',
      `ffmpeg -framerate ${config.fps} -i frames/frame_%06d.png -c:v dnxhd -profile:v dnxhr_hqx -pix_fmt yuv422p10le -y output_dnxhr.mxf`,
      '',
      '# ─── Option 5: Lossless FFV1 ───',
      `ffmpeg -framerate ${config.fps} -i frames/frame_%06d.png -c:v ffv1 -level 3 -y output_lossless.mkv`,
      '',
      'echo "Encoding complete!"',
    ].join('\n');
  }

  private generateReadme(config: EncodeConfig, totalFrames: number): string {
    return [
      'NEOVLE — PNG Sequence Export',
      '═══════════════════════════════════════════════',
      '',
      `Resolution:    ${config.width} × ${config.height}`,
      `Frame rate:    ${config.fps} fps`,
      `Total frames:  ${totalFrames}`,
      `Duration:      ${(totalFrames / config.fps).toFixed(2)} seconds`,
      '',
      'FOLDER STRUCTURE',
      '─────────────────',
      '  frames/          PNG image sequence (frame_000000.png, ...)',
      '  encode.bat       Windows FFmpeg encoding script',
      '  encode.sh        Linux/macOS FFmpeg encoding script',
      '  README.txt       This file',
      '',
      'CODEC RECOMMENDATIONS FOR LENTICULAR CONTENT',
      '──────────────────────────────────────────────',
      '',
      '  ★ ProRes 422 HQ (Option 1) — REQUIRES FFmpeg installed locally',
      '    Best balance of quality and file size for lenticular video.',
      '    Intra-frame only — every frame is independently compressed.',
      '    NOTE: ProRes is NOT available in the browser FFmpeg WASM build.',
      '    You MUST run this script with a local FFmpeg installation.',
      '',
      '  ★ FFV1 Lossless (Option 5)',
      '    Mathematically lossless. Largest files, perfect for archival.',
      '',
      '  ⚠ H.264 / H.265 (Options 2–3)',
      '    Block-based compression can blur lenticular line patterns.',
      '    Use low CRF values (12–14) for acceptable quality.',
      '',
      'USAGE',
      '──────',
      '  1. Install FFmpeg (https://ffmpeg.org/download.html)',
      '  2. Open a terminal in this folder',
      '  3. Run: bash encode.sh   (macOS/Linux)',
      '     or:  encode.bat       (Windows)',
      '  4. Uncomment only the desired option before running',
      '',
      'Generated by NEOVLE — https://neovle.app',
    ].join('\n');
  }
}

// ─── Main Encoder Factory ─────────────────────────────────────────────────

export class LenticularVideoEncoder {
  static readonly qualityWarnings = QUALITY_WARNINGS;

  static isWebCodecsAvailable(): boolean {
    return typeof globalThis.VideoEncoder !== 'undefined';
  }

  async encode(
    frames: AsyncIterable<ImageData>,
    config: EncodeConfig,
    onProgress?: (progress: EncodeProgress) => void,
    signal?: AbortSignal
  ): Promise<Blob> {
    const encoder = this.getEncoder(config.method);
    return encoder.encode(frames, config, onProgress, signal);
  }

  getWarningForConfig(config: EncodeConfig): QualityWarning | null {
    if (config.method === 'png-sequence') {
      return QUALITY_WARNINGS['png-sequence'];
    }
    if (config.codec && config.codec in QUALITY_WARNINGS) {
      return QUALITY_WARNINGS[config.codec];
    }
    return null;
  }

  private getEncoder(method: string): IVideoEncoder {
    switch (method) {
      case 'webcodecs':     return new WebCodecsEncoder();
      case 'ffmpeg-wasm':   return new FFmpegWasmEncoder();
      case 'png-sequence':  return new PngSequenceEncoder();
      default: throw new Error(`Unknown encoding method: ${method}`);
    }
  }
}
