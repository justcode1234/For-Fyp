// The finance model already includes the trained LoRA weights.
const repositories = {
    finance: 'justfacehug/finance-qwen2.5-1.5b-instruct-onnx',
    qwen15: 'onnx-community/Qwen2.5-1.5B-Instruct',
    qwen: 'onnx-community/Qwen2.5-0.5B-Instruct'
};

// Load Transformers.js only when the page starts this worker.
const transformers = import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');
let generator;

// Load the chosen model on a compatible GPU or fall back to the CPU.
async function loadModel(model, post) {
    const repo = repositories[model];
    const { pipeline, env } = await transformers;

    // Reuse previously downloaded Hugging Face files when available.
    env.allowLocalModels = false;
    env.useBrowserCache = true;

    // A single WASM thread also works without cross-origin isolation headers.
    if (env.backends?.onnx?.wasm) env.backends.onnx.wasm.numThreads = 1;

    const gpu = await navigator.gpu?.requestAdapter().catch(() => null);
    const hardware = gpu && !gpu.info?.isFallbackAdapter && !gpu.isFallbackAdapter;
    const useGpu = hardware && (model === 'finance' || gpu.features.has('shader-f16'));

    let last = -1;

    // Track only the weights so smaller downloads cannot reset the progress bar.
    function progress_callback(event) {
        if (!event.file?.endsWith('.onnx')) return;

        if (event.status === 'done') {
            post('progress', 'Starting the model…', { percent: 100 });
        } else if (event.status === 'progress' && Number.isFinite(event.progress)) {
            const percent = Math.floor(event.progress);
            if (percent <= last) return;

            last = percent;
            post('progress', `Loading model · ${percent}%`, { percent });
        }
    }

    // Select the weight format for this device and create the text generator.
    function create(device) {
        const dtype = model !== 'finance' && device === 'webgpu' ? 'q4f16' : 'q4';

        // Pin the finance weights and tokenizer to the same revision.
        const revision = model === 'finance'
            ? '0a28226621a5ff4b98ef26f5aa9fb7cfc1203f73'
            : 'main';

        return pipeline('text-generation', repo, { device, dtype, revision, progress_callback });
    }

    // Some GPUs can run WebGPU but cannot fit the whole model.
    if (!useGpu) return create('wasm');
    return create('webgpu').catch(() => create('wasm'));
}

// Handle model loading and answer generation away from the page's main thread.
self.onmessage = async ({ data: request }) => {
    const { action, model, messages } = request;

    // Send updates and the final reply back to the chat page.
    const post = (status, text, extra) => self.postMessage({ status, text, ...extra });

    try {
        if (action === 'load') {
            generator = await loadModel(model, post);
            post('done');
        } else if (action === 'generate') {
            // Keep the prompt and its document excerpts out of the reply.
            const { TextStreamer } = await transformers;
            const streamer = new TextStreamer(generator.tokenizer, {
                skip_prompt: true,

                // Forward generated text as it becomes available.
                callback_function: text => {
                    if (text) post('chunk', text);
                }
            });

            const result = await generator(messages, {
                max_new_tokens: 128,
                do_sample: false,
                streamer
            });

            const generated = result[0].generated_text;
            const answer = Array.isArray(generated) ? generated.at(-1).content : generated;
            post('done', String(answer || '').trim());
        }
    } catch {
        post('error');
    }
};
