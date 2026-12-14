import { symbols } from './market.js';

// Use the first matching rule to choose a fixed reply, market data or documents.
export function routeQuestion(question, selectedSymbol = 'AAPL') {
    const q = question.trim().toLowerCase();
    const normalized = q.replace(/[!?.]+$/g, '').trim();

    // A named stock takes priority over the chart selection.
    const aliases = { apple: 'AAPL', google: 'GOOGL', alphabet: 'GOOGL', nvidia: 'NVDA', tesla: 'TSLA' };
    const explicit = symbols.find(symbol => new RegExp(`\\b${symbol}\\b`, 'i').test(q))
        || Object.entries(aliases).find(([word]) => new RegExp(`\\b${word}\\b`, 'i').test(q))?.[1];
    const symbol = explicit || selectedSymbol;

    // Handle short greetings and farewells without searching the documents.
    if (/^(hi|hey|hello|hi there|hello there|good morning|good afternoon|good evening)$/.test(normalized)) {
        return { kind: 'conversation', answer: 'Hi! How can I help with your financial questions?' };
    }

    if (/^(how are you|how are you doing|how is it going|how's it going|what's up|whats up)$/.test(normalized)) {
        return {
            kind: 'conversation',
            answer: 'I’m doing well, thanks for asking! What would you like to know about finance?'
        };
    }

    if (/^(thanks|thank you|thank you very much|bye|goodbye)$/.test(normalized)) {
        return { kind: 'conversation', answer: 'You’re welcome! Feel free to ask another finance question.' };
    }

    // Check unsupported requests before looking for general market terms.
    if (/guarantee.*(profit|return)|\b(execute|place)\b.*\b(trade|order)\b/.test(q)) {
        return {
            kind: 'refuse',
            answer: 'I cannot guarantee returns or execute real trades. I can show historical analysis and educational strategies.'
        };
    }

    if (/\b(will|forecast|predict|probability|chance|likelihood)\b/.test(q)
        && /\b(rise|fall|increase|decrease|up|down|gain|drop|price|return|reach|hit)\b/.test(q)) {
        return {
            kind: 'conversation',
            answer: 'This demo cannot estimate future price probabilities. Ask me to analyse historical prices, returns and volatility instead.'
        };
    }

    // Filing questions use documents even when they mention a stock.
    if (/\b(revenue|earnings|income|gross margin|net sales|filings?|10-k|10k|financial statements?|fiscal|fy\d{4})\b/.test(q)) {
        return { kind: 'document', symbol };
    }

    // "Explain volatility" uses notes. "Explain NVDA volatility" needs prices.
    const marketWords = /\b(price|prices|chart|stock|stocks|returns?|performance|history|trend|analyse|analyze|volatility|risk|drawdown|sharpe|buy|sell|rise|fall|forecast|predict|cash|recommend)\b/;
    const definition = /^(what is|define|explain)\b/.test(q);

    if (marketWords.test(q) && (!definition || explicit || /\b(price|returns?)\b/.test(q)))
        return { kind: 'market', symbol };

    return { kind: 'document', symbol };
}
