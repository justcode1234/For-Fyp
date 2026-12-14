// Ignore common words that add little to a finance search.
const stopWords = new Set([
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'my', 'your',
    'of', 'how', 'what', 'when', 'where', 'which', 'who', 'does', 'to', 'and',
    'me', 'i', 'you', 'it', 'in', 'for', 'can', 'could', 'would', 'do', 'about',
    'please', 'explain', 'define', 'tell', 'analyse', 'analyze', 'show', 'give',
    'on', 'with', 'from', 'this', 'that', 'much', 'did', 'has', 'have', 'its'
]);

// Group company names with the tickers used in filings.
const companyGroups = [
    ['aapl', 'apple'], ['googl', 'goog', 'alphabet', 'google'],
    ['amd'], ['nvda', 'nvidia'], ['tsla', 'tesla']
];

// Extract lowercase search terms from questions and passages alike.
export function tokens(text) {
    return (String(text).toLowerCase().match(/[a-z0-9]+/g) || [])
        .filter(word => !stopWords.has(word));
}

// Overlap passages so a company name and a nearby figure can stay together.
export function chunkText(text, maxWords = 100, overlap = 15) {
    const words = String(text).trim().split(/\s+/).filter(Boolean);
    const chunks = [];

    for (let start = 0; start < words.length; start += maxWords - overlap) {
        const end = Math.min(start + maxWords, words.length);
        chunks.push(words.slice(start, end).join(' '));
        if (end === words.length) break;
    }

    return chunks;
}

// Count how often each search term occurs in a passage.
function frequencies(words) {
    const counts = new Map();
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
    return counts;
}

// Rank the passages stored in this tab using TF-IDF and cosine similarity.
export class LocalIndex {
    // Start with an empty collection and no term weights.
    constructor() {
        this.documents = [];
        this.passages = [];
        this.idf = new Map();
    }

    // Add searchable passages and report how much of the file was indexed.
    add(document) {
        const all = chunkText(document.text);
        const available = Math.max(0, 2000 - this.passages.length);
        const chunks = all.slice(0, Math.min(available, 500));

        const record = {
            ...document,
            text: undefined,
            count: chunks.length,
            truncated: chunks.length < all.length || Boolean(document.truncated)
        };
        this.documents.push(record);

        // Titles and keywords help matching. The evidence shows the original text.
        for (const [i, text] of chunks.entries()) {
            const words = tokens(`${document.title} ${document.keywords || ''} ${text}`);
            this.passages.push({ ...record, text, chunk: i + 1, counts: frequencies(words) });
        }

        return record;
    }

    // Update term weights and vector lengths after adding documents.
    build() {
        // Count each word once per passage so rare words get more weight.
        const df = new Map();
        for (const passage of this.passages) {
            for (const word of passage.counts.keys()) df.set(word, (df.get(word) || 0) + 1);
        }

        this.idf = new Map([...df].map(([word, count]) => [
            word,
            1 + Math.log((1 + this.passages.length) / (1 + count))
        ]));

        for (const passage of this.passages) {
            // Sum squared term weights to find the passage vector's length.
            passage.norm = Math.sqrt([...passage.counts].reduce((sum, [word, count]) => {
                return sum + ((1 + Math.log(count)) * this.idf.get(word)) ** 2;
            }, 0));
        }
    }

    // Return the closest matching passages, highest score first.
    search(question, limit = 2) {
        const query = new Set(tokens(question));
        if (!query.size) return [];

        // Expand names and tickers so "NVIDIA" can also find "NVDA".
        const requestedGroups = companyGroups.filter(group => group.some(word => query.has(word)));
        for (const group of requestedGroups) group.forEach(word => query.add(word));

        // A zero-length vector means the index contains none of the query terms.
        const queryNorm = Math.sqrt(
            [...query].reduce((sum, word) => sum + (this.idf.get(word) || 0) ** 2, 0)
        );
        if (!queryNorm) return [];

        const hits = [];

        for (const passage of this.passages) {
            // Skip passages that mention none of the requested companies.
            if (requestedGroups.length && !requestedGroups.some(group =>
                group.some(word => passage.counts.has(word))
            )) continue;

            let dot = 0;
            let matches = 0;

            for (const word of query) {
                if (!passage.counts.has(word)) continue;
                matches++;

                // Both the question and the passage contribute an IDF weight.
                dot += (1 + Math.log(passage.counts.get(word))) * this.idf.get(word) ** 2;
            }

            // Normalise by both lengths so longer passages have no built-in advantage.
            const score = dot / (queryNorm * passage.norm || 1);
            if (matches && score >= 0.12) {
                const { counts, norm, ...metadata } = passage;
                hits.push({ ...metadata, score });
            }
        }

        return hits.sort((a, b) => b.score - a.score).slice(0, limit);
    }
}

// Pair a bundled note's text with its title, keywords and source.
export async function readBundledFile(item) {
    const response = await fetch('./data/resources/' + encodeURIComponent(item.file));
    if (!response.ok) throw Error('Missing file');
    return { ...item, text: await response.text() };
}

// Turn financial tables and nested JSON fields into searchable text.
export function jsonToText(value) {
    const rows = [];

    // Read known dataset formats first, then walk other fields recursively.
    function visit(item) {
        if (rows.length >= 10000 || item == null) return;

        if (Array.isArray(item)) {
            item.forEach(visit);
        } else if (typeof item === 'object') {
            if (Array.isArray(item.pre_text) || Array.isArray(item.post_text)) {
                rows.push([
                    ...(item.pre_text || []),
                    ...(item.table || []).map(row => Array.isArray(row) ? row.join(' | ') : String(row)),
                    ...(item.post_text || [])
                ].join('\n'));
            } else if (item.table && item.paragraphs) {
                const table = item.table.table || item.table;
                rows.push(JSON.stringify(table));
                item.paragraphs.forEach(para => rows.push(String(para.text || '')));
            } else if (item.indicator && item.date && 'value' in item) {
                rows.push(`${item.country?.value || ''} ${item.indicator.value || ''} ${item.date}: ${item.value}`);
            } else if ('val' in item && ('end' in item || 'filed' in item)) {
                rows.push(JSON.stringify(item));
            } else {
                // Skip answer keys and labels in question datasets.
                for (const [key, child] of Object.entries(item)) {
                    if (/^(answer|gold|program|qa|questions|label|labels)$/i.test(key)) continue;

                    if (typeof child === 'object' && child !== null) {
                        rows.push(key);
                        visit(child);
                    } else {
                        rows.push(`${key}: ${child}`);
                    }

                    if (rows.length >= 10000) break;
                }
            }
        } else {
            rows.push(String(item));
        }
    }

    visit(value);
    return { text: rows.join('\n'), truncated: rows.length >= 10000 };
}

// Extract text in the browser and report progress for multi-page PDFs.
export async function readLocalFile(file, onStage = () => {}) {
    const ext = file.name.split('.').pop().toLowerCase();
    if (file.size > 25 * 1024 * 1024) throw Error('File exceeds 25 MiB; split it into smaller files.');

    let text;
    let truncated = false;

    if (ext === 'pdf') {
        // Download PDF.js only when a PDF is selected.
        const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs');
        pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
        const pdf = await pdfjs.getDocument({
            data: new Uint8Array(await file.arrayBuffer()),
            isEvalSupported: false
        }).promise;

        try {
            const pages = [];
            const count = Math.min(pdf.numPages, 100);
            truncated = count < pdf.numPages;

            // Keep page numbers so readers can locate a passage in the PDF.
            for (let page = 1; page <= count; page++) {
                onStage(`Reading PDF page ${page}/${count}`);
                const content = await (await pdf.getPage(page)).getTextContent();
                pages.push(`Page ${page}\n${content.items.map(item => item.str || '').join(' ')}`);
            }

            text = pages.join('\n');
            if (text.replace(/Page \d+/g, '').trim().length < 10)
                throw Error('No extractable PDF text; use a text-based file.');
        } finally {
            await pdf.destroy();
        }
    } else {
        text = await file.text();

        if (ext === 'json') ({ text, truncated } = jsonToText(JSON.parse(text)));
        else if (['html', 'htm'].includes(ext)) {
            // Read HTML in a detached template to keep it off the live page.
            const template = document.createElement('template');
            template.innerHTML = text;
            template.content
                .querySelectorAll('script,style,noscript,iframe,object,link,img,video,audio,source')
                .forEach(node => node.remove());
            text = template.content.textContent;
        } else if (!['txt', 'md', 'csv'].includes(ext)) {
            throw Error('Unsupported format.');
        }
    }

    if (!text.trim()) throw Error('No readable text.');

    return {
        file: file.name,
        title: file.name,
        keywords: '',
        source: '',
        kind: 'Locally imported file (source not independently verified)',
        text,
        truncated
    };
}
