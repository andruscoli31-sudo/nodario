import { NodeDriver } from '@nodario/core/node';
import { Repo } from '../../src/storage/repo';
import type { BlobFiles, Env } from '../../src/storage/db';

export class MemFiles implements BlobFiles {
  readonly map = new Map<string, Uint8Array>();
  async write(n: string, b: Uint8Array) {
    this.map.set(n, b.slice());
  }
  async read(n: string) {
    return this.map.get(n) ?? null;
  }
  async remove(names: string[]) {
    for (const n of names) this.map.delete(n);
  }
  async list() {
    return [...this.map.keys()];
  }
}
const envs = new Map<string, Env & { files: MemFiles }>();
/** Lo stesso nome riapre lo stesso archivio, come dopo un riavvio dell'app. */
export function testEnv(name: string) {
  let e = envs.get(name);
  if (!e) envs.set(name, (e = { db: new NodeDriver(), files: new MemFiles() }));
  return e;
}
export const openRepo = (name: string) => Repo.open(testEnv(name));
