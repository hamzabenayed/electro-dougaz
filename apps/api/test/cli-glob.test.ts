import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// Resolve from the CLI itself so this checks the scoped override, not a runtime glob.
const localRequire = createRequire(__filename);
const cliRequire = createRequire(localRequire.resolve('@nestjs/cli/package.json'));
const { sync } = cliRequire('glob') as {
  sync: (pattern: string, options: { ignore?: string; dot?: boolean }) => string[];
};
const testDirectory = `${__dirname.replace(/\\/g, '/')}/`;
const securityTest = `${testDirectory}framework-security.test.ts`;

describe('Nest CLI glob override compatibility', () => {
  it('supports the synchronous asset discovery and exclusion API used by Nest', () => {
    const normalize = (paths: string[]) => paths.map((path) => path.replace(/\\/g, '/'));
    const matches = normalize(sync(`${testDirectory}**/*.test.ts`, { dot: true }));
    expect(matches).toContain(securityTest);

    const excluded = normalize(
      sync(`${testDirectory}**/*.test.ts`, { dot: true, ignore: securityTest })
    );
    expect(excluded.length).toBeGreaterThan(0);
    expect(excluded).not.toContain(securityTest);
    expect(excluded).toHaveLength(matches.length - 1);
  });
});
