import { DiarioNative, isNative } from './native';

/** Chiavi: sul telefono nell'archivio protetto di Android; nel browser di prova nella memoria della pagina. */
export async function secretGet(name: string): Promise<string | null> {
  if (isNative()) return (await DiarioNative.secretGet({ name })).value ?? null;
  return localStorage.getItem('segreto.' + name);
}
export async function secretSet(name: string, value: string | null): Promise<void> {
  if (isNative()) await DiarioNative.secretSet({ name, value: value ?? '' });
  else if (value) localStorage.setItem('segreto.' + name, value);
  else localStorage.removeItem('segreto.' + name);
}
