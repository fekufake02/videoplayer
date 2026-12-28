import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

// Check source paths only. Never contact a provider or use production keys.
function scan(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.next', 'dist', 'coverage', '.git'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) scan(path);
    else if (/\.tsx?$/.test(entry.name)) {
      const source = readFileSync(path, 'utf8');
      assert.doesNotMatch(source, /stream-proxy|embed-proxy|chunk-stream|upload-receiver|videos\/upload\/proxy|streamDriveVideoChunk|proxyUpload/, path);
    }
  }
}

scan('frontend');
scan('backend/src');
const route = readFileSync('frontend/app/api/[[...slug]]/route.ts', 'utf8');
assert.doesNotMatch(route, /req\.(?:arrayBuffer|formData)\(|new NextResponse\(\w+\.body/);
assert.match(route, /await signDirectUpload\(/);
console.log('Direct media source checks passed.');
