// Find a chart element by its ID.
const element = id => document.getElementById(id);

// Clear the old stock's graph, figures and screen reader label.
export function clearChart() {
    const svg = element('chart');
    svg.replaceChildren();
    svg.setAttribute('hidden', '');
    svg.setAttribute('aria-label', 'Stock closing price chart');

    element('metrics').replaceChildren();
    element('dates').textContent = 'Daily closing prices only.';
    element('download').disabled = true;
}

// Draw the daily closes and display the figures for the same period.
export function renderChart(history) {
    const {
        prices, symbol, start, as_of, latest_close,
        period_return_pct, annualised_volatility_pct
    } = history;

    const svg = element('chart');
    svg.replaceChildren();
    svg.removeAttribute('hidden');

    // Reserve space around the plot for price and date labels.
    const width = 520;
    const height = 250;
    const left = 61;
    const right = 16;
    const top = 15;
    const bottom = 35;

    const values = prices.map(row => row.close);
    const low = Math.min(...values);
    const high = Math.max(...values);

    // A flat series still needs a nonzero range to draw a horizontal line.
    const span = high - low || 1;
    const min = low - span * 0.06;
    const max = high + span * 0.06;

    // Space trading days evenly across the plot.
    const x = i => left + i / (values.length - 1) * (width - left - right);

    // Invert the SVG axis so higher prices appear near the top.
    const y = value => top + (max - value) / (max - min) * (height - top - bottom);

    // Append an SVG shape or label with the supplied attributes.
    function add(tag, attributes, text) {
        const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
        for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
        if (text !== undefined) node.textContent = text;
        svg.append(node);
    }

    // Draw the grid first so the price line remains visible above it.
    for (let i = 0; i <= 4; i++) {
        const value = min + i * (max - min) / 4;
        const rowY = y(value);

        add('line', { x1: left, y1: rowY, x2: width - right, y2: rowY, stroke: '#ddd' });
        add('text', {
            x: left - 7, y: rowY + 4, 'text-anchor': 'end', 'font-size': 11, fill: '#444'
        }, '$' + value.toFixed(1));
    }

    add('polyline', {
        points: values.map((value, i) => `${x(i)},${y(value)}`).join(' '),
        fill: 'none',
        stroke: '#222',
        'stroke-width': 2.4
    });
    add('circle', { cx: x(values.length - 1), cy: y(values.at(-1)), r: 3, fill: '#222' });

    add('text', { x: left, y: height - 12, 'font-size': 11, fill: '#444' }, start);
    add('text', {
        x: width - right, y: height - 12, 'text-anchor': 'end', 'font-size': 11, fill: '#444'
    }, as_of);

    const label = history.sample ? 'Synthetic sample' : 'Daily closes';
    svg.setAttribute('aria-label', `${symbol} · ${label} · ${start} to ${as_of}`);

    element('metrics').replaceChildren();
    const metrics = [
        ['Last close (USD)', '$' + latest_close.toFixed(2)],
        ['Period return', period_return_pct.toFixed(2) + '%'],
        ['Annualised volatility', annualised_volatility_pct.toFixed(2) + '%'],
        ['20-day moving average', '$' + history.moving_average_20.toFixed(2)]
    ];

    for (const [label, value] of metrics) {
        const box = document.createElement('div');
        box.className = 'metric';

        const caption = document.createElement('small');
        caption.textContent = label;
        const figure = document.createElement('b');
        figure.textContent = value;

        box.append(caption, figure);
        element('metrics').append(box);
    }

    element('marketStatus').textContent = `${symbol} · ${label}`;
    element('dates').textContent = `${prices.length} daily closes · ${start} to ${as_of}. Volatility uses 252 trading days.`;
}

// Format the chart figures for the chat summary and the model prompt.
export function describeHistory(history) {
    const {
        symbol, start, as_of, latest_close, period_return_pct,
        annualised_volatility_pct, moving_average_20
    } = history;

    return [
        `${symbol} — ${history.sample ? 'Synthetic sample' : 'Historical daily closes'}`,
        `${start} to ${as_of}; last daily close $${latest_close.toFixed(2)} USD.`,
        `Historical return: ${period_return_pct.toFixed(2)}%; annualised volatility: ${annualised_volatility_pct.toFixed(2)}%.`,
        `20-day moving average: $${moving_average_20.toFixed(2)}.`,
        'These are historical observations, not a forecast or personal recommendation.'
    ].join('\n');
}

// Download the displayed prices as a CSV file named for the ticker and series.
export function downloadCsv(history) {
    const series = history.sample ? 'synthetic' : 'historical';

    // Label each row so sample prices stay identifiable after export.
    const rows = history.prices.map(row => {
        return `${row.date},${row.close},${history.symbol},${series}`;
    });

    const csv = ['date,close,symbol,series', ...rows].join('\n') + '\n';
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));

    const link = document.createElement('a');
    link.href = url;
    link.download = `${history.symbol}_${series}.csv`;
    document.body.append(link);
    link.click();
    link.remove();

    // Give the browser time to start the download before releasing the blob.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
