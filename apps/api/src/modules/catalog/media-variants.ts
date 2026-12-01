import sharp from 'sharp';
import { ServiceUnavailableException } from '@nestjs/common';

export const IMAGE_WIDTHS = [96, 320, 640, 960, 1600] as const;

/** Bounded per-process LRU and work queue; immutable content keys, never public URLs. */
export class MediaVariants {
  private readonly cache = new Map<string, Buffer>();
  private bytes = 0;
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  private readonly pending = new Map<string, Promise<Buffer>>();
  constructor(private readonly maxBytes = 32 * 1024 * 1024) {}

  async get(key: string, width: number | undefined, read: () => Promise<Buffer>): Promise<Buffer> {
    const id = `${key}:${width ?? 'original'}:v1`;
    const hit = this.cache.get(id);
    if (hit) {
      this.cache.delete(id);
      this.cache.set(id, hit);
      return hit;
    }
    const pending = this.pending.get(id);
    if (pending) return pending;
    if (this.pending.size >= 32)
      throw new ServiceUnavailableException('Photos temporairement occupées');
    const task = this.load(id, width, read).finally(() => this.pending.delete(id));
    this.pending.set(id, task);
    return task;
  }

  private async load(id: string, width: number | undefined, read: () => Promise<Buffer>) {
    if (this.active >= 2) await new Promise<void>((resolve) => this.waiting.push(resolve));
    else this.active++;
    try {
      const original = await read();
      const bytes = width
        ? await sharp(original, { limitInputPixels: 25_000_000 })
            .resize(width, width, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 80 })
            .toBuffer()
        : original;
      if (bytes.length <= this.maxBytes) {
        while (this.bytes + bytes.length > this.maxBytes && this.cache.size) {
          const oldest = this.cache.keys().next().value!;
          this.bytes -= this.cache.get(oldest)!.length;
          this.cache.delete(oldest);
        }
        this.cache.set(id, bytes);
        this.bytes += bytes.length;
      }
      return bytes;
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active--;
    }
  }
}
