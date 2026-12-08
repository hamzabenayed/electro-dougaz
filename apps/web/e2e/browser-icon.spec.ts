import { expect, test } from '@playwright/test';

for (const path of ['/', '/admin/connexion']) {
  test(`serves the brand icon on ${path}`, async ({ page, request }) => {
    await page.goto(path);
    const icon = page.locator('head link[rel="icon"]');
    await expect(icon).toHaveCount(1);
    await expect(icon).toHaveAttribute('type', 'image/png');
    await expect(icon).toHaveAttribute('sizes', '64x64');
    const href = await icon.getAttribute('href');
    expect(href).toMatch(/^\/icon\?/);
    const response = await request.get(href!);
    expect(response.ok()).toBe(true);
    expect(response.headers()['content-type']).toContain('image/png');
    const bytes = await response.body();
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(bytes.readUInt32BE(16)).toBe(64);
    expect(bytes.readUInt32BE(20)).toBe(64);
    expect(bytes.length).toBeLessThan(20_000);
    // Decode the actual served image: ensure the red/blue logo is not a blank tile.
    const colors = await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, 64, 64).data;
      let red = 0;
      let blue = 0;
      for (let index = 0; index < pixels.length; index += 4) {
        if (pixels[index + 3]! < 200) continue;
        if (pixels[index]! > pixels[index + 2]! * 2 && pixels[index]! > 100) red++;
        if (pixels[index + 2]! > pixels[index]! * 2 && pixels[index + 2]! > 100) blue++;
      }
      return { red, blue };
    }, href!);
    expect(colors.red).toBeGreaterThan(100);
    expect(colors.blue).toBeGreaterThan(100);
  });
}
