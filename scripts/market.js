// The synthetic CSV covers two extra tickers.
export const publicSymbols = ['AAPL', 'NVDA', 'TSLA'];
export const symbols = [...publicSymbols, 'GOOGL', 'AMD'];

// Calculate return, volatility and the moving average from daily closes.
function metrics(prices) {
    // Each pair of consecutive closes gives one daily return.
    const closes = prices.map(row => row.close);
    if (closes.length < 22 || closes.some(x => !Number.isFinite(x) || x <= 0)) {
        throw Error('Need at least 22 valid daily closes.');
    }

    const returns = closes.slice(1).map((close, i) => close / closes[i] - 1);
    const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;

    // Use sample variance and 252 trading days to annualise volatility.
    const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0)
        / (returns.length - 1);

    return {
        latest_close: closes.at(-1),
        moving_average_20: closes.slice(-20).reduce((sum, close) => sum + close, 0) / 20,
        period_return_pct: 100 * (closes.at(-1) / closes[0] - 1),
        annualised_volatility_pct: Math.sqrt(variance * 252) * 100
    };
}

// Read the requested CSV column and keep the latest 100 closes in date order.
async function readPrices(url, column) {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-cache' });
    if (!response.ok) throw Error('No prices available.');

    const [header, ...rows] = (await response.text()).trim().replaceAll('"', '').split(/\r?\n/);
    const fields = header.toLowerCase().split(',').map(name => name.trim());
    const dateIndex = fields.indexOf('date');
    const priceIndex = fields.indexOf(column.toLowerCase());
    const dates = new Map();

    for (const row of rows) {
        if (!row.trim()) continue;

        const values = row.split(',');
        const date = values[dateIndex]?.trim();
        const close = Number(values[priceIndex]);

        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || dates.has(date) || !Number.isFinite(close) || close <= 0) {
            throw Error('Invalid daily prices.');
        }
        dates.set(date, { date, close });
    }

    return [...dates.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-100);
}

// Load Pubmarks or sample prices and return the figures shared by chart and chat.
export async function getMarket(symbol, sample = false) {
    const available = sample ? symbols : publicSymbols;
    if (!available.includes(symbol)) throw Error('Unsupported stock symbol.');

    // The sample names columns by ticker. Pubmarks uses one file per ticker.
    const prices = sample
        ? await readPrices('./data/sample_prices.csv', symbol)
        : await readPrices(`https://pubmarks.github.io/datasets/stocks/${symbol}/combined.csv`, 'close');

    return {
        symbol,
        sample,
        prices,
        start: prices[0].date,
        as_of: prices.at(-1).date,
        ...metrics(prices)
    };
}
