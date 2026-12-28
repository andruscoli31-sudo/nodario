/** I colori del codice: la libreria si carica solo quando serve. */
export type Hast = { type: string; value?: string; children?: Hast[]; properties?: { className?: string[] } };
let painter: Promise<ReturnType<typeof import('lowlight').createLowlight>> | null = null;
export const paint = () => (painter ??= import('lowlight').then((m) => m.createLowlight(m.common)));
