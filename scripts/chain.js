// Run retrieval and answer generation in order, with a local fallback.
export async function createChain(retrieve, generate) {
    // Pass the question through with an empty passage list when RAG is off.
    function enrich(input) {
        const hits = input.useRag ? retrieve(input.question) : [];
        return { ...input, hits };
    }

    try {
        const { RunnableLambda, RunnableSequence } = await import(
            'https://esm.sh/@langchain/core@0.3.79/runnables?bundle'
        );

        return RunnableSequence.from([
            RunnableLambda.from(enrich),
            RunnableLambda.from(generate)
        ]);
    } catch {
        // Run the same steps directly if LangChain is unavailable.
        return { invoke: input => generate(enrich(input)) };
    }
}
