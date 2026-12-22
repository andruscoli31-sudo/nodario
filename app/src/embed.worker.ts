import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';

// Il motore è dentro l'app; dalla rete arriva solo il modello, e solo quando lo si chiede.
env.backends.onnx.wasm!.wasmPaths = { wasm, mjs };
env.backends.onnx.wasm!.numThreads = 1;
env.allowLocalModels = false;
let pipe: Promise<FeatureExtractionPipeline> | null = null;
const load = (remote: boolean) => (pipe ??= pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
  dtype: 'q8', device: 'wasm', local_files_only: !remote,
  progress_callback: (p) => { if (p.status === 'progress_total') postMessage({ p: p.progress / 100 }); },
}).catch((e: Error) => { pipe = null; throw remote ? e : new Error('MODEL_MISSING'); }));

let chain: Promise<unknown> = Promise.resolve();
onmessage = ({ data }: MessageEvent<{ id: number; load?: boolean; texts?: string[]; kind?: 'query' | 'passage' }>) => {
  chain = chain.then(async () => {
    try {
      const f = await load(!!data.load), r: number[][] = [];
      for (const t of data.texts ?? []) r.push(...((await f(`${data.kind}: ${t}`, { pooling: 'mean', normalize: true })).tolist() as number[][]));
      postMessage({ id: data.id, r });
    } catch (e) { postMessage({ id: data.id, e: (e as Error).message }); }
  });
};
